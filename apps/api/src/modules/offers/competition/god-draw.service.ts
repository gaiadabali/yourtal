import { randomBytes } from "node:crypto";
import { toBusinessFacingMember } from "@yourtal/contracts/avatar/avatar";
import { postcodeStates } from "@yourtal/contracts/areas/data";
import {
  competitionJurisdictionSchema,
  type CompetitionJurisdiction,
  type CreateCompetition,
  type StudioCompetition,
} from "@yourtal/contracts/competition/competition";
import { commitmentOf } from "@yourtal/contracts/competition/draw";
import type { MemberGodDraw } from "@yourtal/contracts/competition/god-draw";
import type { AvatarPerson, AvatarService } from "../../avatar/avatar.service";
import { isUuid } from "../offer-params";
import { competitionModeFor, jurisdictionInRegion, mayDraw } from "./competition-gate";
import type { Region } from "./competition-rows";
import { CompetitionError, type CompetitionService } from "./competition.service";
import type { CompetitionRow, CompetitionStore } from "./competition.store";
import { runDraw } from "./draw-run";
import type { GodDrawStore } from "./god-draw.store";
import { issueCompetitionEntryHolding } from "./prize-issuer";

export interface GodDrawDeps {
  readonly competitions: CompetitionService;
  readonly store: CompetitionStore;
  readonly godStore: GodDrawStore;
  readonly avatars: Pick<AvatarService, "view">;
  /** GOD_DRAW. Off: no routes act, no member is entered, members see nothing. */
  readonly enabled: boolean;
  /** GOD_DRAW_BUSINESS_ID: the house business account staff made through normal onboarding. */
  readonly houseBusinessId: string | null;
  /** The same staging switch as every competition (refused on APP_ENV=production). */
  readonly stagingEnabled: boolean;
  readonly now?: () => Date;
}

/** Where a member's entry goes: their state from the area list, or ID. */
type Placement =
  | { readonly kind: "placed"; readonly jurisdiction: CompetitionJurisdiction }
  | { readonly kind: "needs_area" }
  | { readonly kind: "area_unclear" };

const OFF: MemberGodDraw = {
  status: "off",
  jurisdiction: null,
  competition: null,
  simulated: false,
};

/**
 * GOD's own draw (WP5-T3, OD-9): one open draw per state, created and drawn by staff, entered
 * automatically on a member's first rewarded completion in the draw's period. Every check a
 * business draw has (permit gate, commit-reveal, one entry per member) applies unchanged; the
 * house business's own permits decide whether a draw is `permitted` or a demo. No prize is
 * issued and the winner is not told, because nobody funds the prize yet (OD-9 is open).
 */
export class GodDrawService {
  private readonly now: () => Date;

  constructor(private readonly deps: GodDrawDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  get enabled(): boolean {
    return this.deps.enabled && this.deps.houseBusinessId !== null;
  }

  private house(): string {
    if (!this.enabled || this.deps.houseBusinessId === null) {
      throw new CompetitionError("god_draw_off");
    }
    return this.deps.houseBusinessId;
  }

  // --- staff ------------------------------------------------------------------------------------

  async create(staffId: string, input: CreateCompetition): Promise<StudioCompetition> {
    const houseId = this.house();
    const { store, godStore } = this.deps;
    const region = await this.deps.competitions.businessRegion(houseId);
    if (!jurisdictionInRegion(region, input.jurisdiction)) {
      throw new CompetitionError("competition_jurisdiction_region");
    }
    const mode = competitionModeFor({
      region,
      jurisdiction: input.jurisdiction,
      permitted: await store.grantedJurisdictions(houseId),
      stagingEnabled: this.deps.stagingEnabled,
    });
    if (mode === null) throw new CompetitionError("competitions_not_permitted");
    const seed = randomBytes(32).toString("hex");
    const row = await store.transaction(async (tx) => {
      await godStore.lock(tx, `god-draw:${input.jurisdiction}`);
      const open = await godStore.openDraws(tx, houseId, region, input.jurisdiction);
      if (open.length > 0) throw new CompetitionError("god_draw_already_open");
      const created = await store.insert(tx, {
        businessId: houseId,
        region,
        jurisdiction: input.jurisdiction,
        promoter: "god",
        mode,
        title: input.title,
        prizeTitle: input.prizeTitle,
        prizeDescription: input.prizeDescription,
        prizeValidDays: input.prizeValidDays,
        prizeHandoverMethods: ["counter"],
        terms: input.terms,
        opensAt: new Date(input.opensAt),
        closesAt: new Date(input.closesAt),
        seedCommitment: commitmentOf(seed),
        seedSecret: seed,
        createdBy: staffId,
      });
      await store.audit(tx, {
        competitionId: created.id,
        region,
        action: "created",
        actorKind: "staff",
        actorRef: staffId,
        detail: {
          promoter: "god",
          mode,
          jurisdiction: input.jurisdiction,
          seedCommitment: created.seedCommitment,
        },
      });
      return created;
    });
    return this.studioView(row);
  }

  async draw(staffId: string, competitionId: string): Promise<StudioCompetition> {
    const houseId = this.house();
    if (!isUuid(competitionId)) throw new CompetitionError("competition_not_found");
    const { store } = this.deps;
    const now = this.now();
    const permitted = await store.grantedJurisdictions(houseId);
    const row = await store.transaction(async (tx) => {
      const found = await store.find(tx, competitionId, true);
      // Staff draw GOD's draws only: a business always runs its own (owner rule 2026-12-07).
      if (found === null || found.promoter !== "god" || found.businessId !== houseId) {
        throw new CompetitionError("competition_not_found");
      }
      if (found.state !== "open") throw new CompetitionError("competition_already_drawn");
      if (found.closesAt > now) throw new CompetitionError("competition_not_closed");
      if (!mayDraw({ ...found, permitted, stagingEnabled: this.deps.stagingEnabled })) {
        throw new CompetitionError("competitions_not_permitted");
      }
      await runDraw(
        store,
        tx,
        found,
        { kind: "staff", ref: staffId },
        { promoter: "god", prize: "not_issued_funding_open" },
      );
      return { ...found, state: "drawn" as const };
    });
    return this.studioView(row);
  }

  private async studioView(row: CompetitionRow): Promise<StudioCompetition> {
    const [view] = await this.deps.competitions.studioViews([row]);
    if (view === undefined) throw new CompetitionError("competition_not_found");
    return view;
  }

  // --- members ----------------------------------------------------------------------------------

  /**
   * Called once per granted completion (the watch completion hook). Enters the member in their
   * state's open draw if this is their first rewarded completion in its period; anything else is
   * a quiet no-op. True only when an entry was made.
   */
  async enterOnCompletion(event: {
    readonly userId: string;
    readonly region: Region;
    readonly completedAt: Date;
  }): Promise<boolean> {
    if (!this.enabled || this.deps.houseBusinessId === null) return false;
    const houseId = this.deps.houseBusinessId;
    const { store, godStore } = this.deps;
    const placement = await this.placementOf(event.userId, event.region);
    if (placement.kind !== "placed") return false;
    const permitted = await store.grantedJurisdictions(houseId);
    const draw = (
      await godStore.openDraws(store.pool, houseId, event.region, placement.jurisdiction)
    ).find((row) => this.takesEntries(row, permitted, event.completedAt));
    if (draw === undefined) return false;
    // A granted completion is an adult in good standing (campaign_view and the earning check).
    const member = toBusinessFacingMember(
      await this.deps.avatars.view({
        userId: event.userId,
        region: event.region,
        adult: true,
        onHold: false,
      }),
    );
    return store.transaction(async (tx) => {
      await godStore.lock(tx, `god-draw-entry:${event.userId}`);
      // One GOD entry per member per period, even if they move state mid-period.
      if ((await godStore.openEntryOf(tx, event.userId)) !== null) return false;
      const entry = await store.insertEntry(tx, {
        competitionId: draw.id,
        region: draw.region,
        userId: event.userId,
        member,
      });
      if (entry === null) return false;
      await issueCompetitionEntryHolding(tx, {
        competitionId: draw.id,
        entryId: entry.id,
        userId: event.userId,
        region: draw.region,
        businessId: draw.businessId,
        title: draw.title,
        expiresAt: draw.closesAt,
      });
      // The entry id, not the person: the audit outlives an erased member.
      await store.audit(tx, {
        competitionId: draw.id,
        region: draw.region,
        action: "entered",
        actorKind: "member",
        actorRef: entry.id,
        detail: {
          via: "god_auto",
          jurisdiction: draw.jurisdiction,
          contactVia:
            member.avatarPhone !== null || member.avatarPoBox !== null
              ? "avatar_contacts"
              : "avatar_email",
        },
      });
      return true;
    });
  }

  /** What the finish screen and the competitions page say about GOD's draw. */
  async statusFor(person: AvatarPerson): Promise<MemberGodDraw> {
    if (!this.enabled || this.deps.houseBusinessId === null) return OFF;
    const houseId = this.deps.houseBusinessId;
    const { store, godStore, competitions } = this.deps;
    const entered = await godStore.openEntryOf(store.pool, person.userId);
    if (entered !== null) {
      const view = await competitions.view(person, entered.competitionId);
      return {
        status: "entered",
        jurisdiction: entered.jurisdiction,
        competition: view,
        simulated: view.mode === "staging_simulation",
      };
    }
    const now = this.now();
    const permitted = await store.grantedJurisdictions(houseId);
    const open = (await godStore.openDraws(store.pool, houseId, person.region)).filter((row) =>
      this.takesEntries(row, permitted, now),
    );
    const none = { jurisdiction: null, competition: null, simulated: false };
    if (open.length === 0) return { status: "no_draw", ...none };
    const placement = await this.placementOf(person.userId, person.region);
    if (placement.kind !== "placed") return { status: placement.kind, ...none };
    const draw = open.find((row) => row.jurisdiction === placement.jurisdiction);
    if (draw === undefined) {
      return { status: "no_draw", ...none, jurisdiction: placement.jurisdiction };
    }
    const [view] = await competitions.memberViews(person.userId, [draw]);
    return {
      status: "not_entered",
      jurisdiction: placement.jurisdiction,
      competition: view ?? null,
      simulated: draw.mode === "staging_simulation",
    };
  }

  /** Open in its period, and still on its footing (a demo needs the staging switch on). */
  private takesEntries(
    row: CompetitionRow,
    permitted: readonly CompetitionJurisdiction[],
    at: Date,
  ): boolean {
    return (
      row.state === "open" &&
      row.opensAt <= at &&
      row.closesAt > at &&
      mayDraw({ ...row, permitted, stagingEnabled: this.deps.stagingEnabled })
    );
  }

  /** The state from the postcode in the member's area, through the fixed area list. */
  private async placementOf(userId: string, region: Region): Promise<Placement> {
    if (region === "ID") return { kind: "placed", jurisdiction: "ID" };
    const postcode = await this.deps.godStore.viewerPostcode(this.deps.store.pool, userId);
    if (postcode === null) return { kind: "needs_area" };
    const states = postcodeStates(region, postcode);
    // A postcode across a state line (15 of them) or only in other territories fits no one draw.
    const parsed = competitionJurisdictionSchema.safeParse(states[0]);
    if (states.length !== 1 || !parsed.success) return { kind: "area_unclear" };
    return { kind: "placed", jurisdiction: parsed.data };
  }
}
