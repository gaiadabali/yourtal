import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { toBusinessFacingMember } from "@yourtal/contracts/avatar/avatar";
import {
  competitionAuditRowSchema,
  type CompetitionErrorCode,
  type CompetitionPermit,
  type CreateCompetition,
  type MemberCompetition,
  type StudioCompetition,
} from "@yourtal/contracts/competition/competition";
import type { CompetitionEntryForm } from "@yourtal/contracts/competition/competition-entry";
import type { StaffCompetition } from "@yourtal/contracts/competition/god-draw";
import { commitmentOf } from "@yourtal/contracts/competition/draw";
import type { AvatarPerson, AvatarService } from "../../avatar/avatar.service";
import type { AvatarMailer } from "../../avatar/mail/avatar-mailer";
import { notifyMember } from "../member-notice";
import { competitionModeFor, jurisdictionInRegion, mayDraw } from "./competition-gate";
import type { CompetitionRow, CompetitionStore, DrawRow, EntryRow } from "./competition.store";
import { toBusinessEntry, toMemberCompetition, toStudioCompetition } from "./competition-view";
import { runDraw } from "./draw-run";
import { issueCompetitionEntryHolding, issuePrizeHolding } from "./prize-issuer";

export class CompetitionError extends Error {
  constructor(readonly code: CompetitionErrorCode) {
    super(code);
  }
}

export interface CompetitionDeps {
  readonly store: CompetitionStore;
  readonly avatars: Pick<AvatarService, "view">;
  readonly stagingEnabled: boolean;
  /** WP3: whether Studio shows the prize handover picker; the methods are stored either way. */
  readonly handoversEnabled?: boolean;
  /** WP4-T6: whether Studio shows "Message avatar" (AVATAR_MESSAGES and AVATAR_INBOX both on). */
  readonly messagesEnabled?: boolean;
  /** WP4-T5: also mails the winner's avatar address (only while AVATAR_INBOX is on). */
  readonly avatarMailer?: Pick<AvatarMailer, "send">;
  readonly now?: () => Date;
}

const ENTRY_PAGE = 500;

/** docs/16 AB: competitions, from Studio's create to the business's draw and GOD's audit. */
export class CompetitionService {
  private readonly now: () => Date;

  constructor(private readonly deps: CompetitionDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  private get store(): CompetitionStore {
    return this.deps.store;
  }

  async businessRegion(businessId: string): Promise<"AU" | "ID"> {
    const region = await this.store.businessRegion(businessId);
    if (region === null) throw new CompetitionError("competition_not_found");
    return region;
  }

  async availability(businessId: string): Promise<StudioCompetitionAvailability> {
    const permitted = await this.store.grantedJurisdictions(businessId);
    return {
      mode:
        permitted.length > 0 ? "permitted" : this.deps.stagingEnabled ? "staging_simulation" : null,
      permittedJurisdictions: permitted,
      handoversAvailable: this.deps.handoversEnabled === true,
      messagesAvailable: this.deps.messagesEnabled === true,
    };
  }

  async create(
    business: { id: string; region: "AU" | "ID" },
    actorId: string,
    input: CreateCompetition,
  ): Promise<StudioCompetition> {
    if (!jurisdictionInRegion(business.region, input.jurisdiction)) {
      throw new CompetitionError("competition_jurisdiction_region");
    }
    const mode = competitionModeFor({
      region: business.region,
      jurisdiction: input.jurisdiction,
      permitted: await this.store.grantedJurisdictions(business.id),
      stagingEnabled: this.deps.stagingEnabled,
    });
    if (mode === null) throw new CompetitionError("competitions_not_permitted");
    const seed = randomBytes(32).toString("hex");
    const row = await this.store.transaction(async (tx) => {
      const created = await this.store.insert(tx, {
        businessId: business.id,
        region: business.region,
        jurisdiction: input.jurisdiction,
        mode,
        title: input.title,
        prizeTitle: input.prizeTitle,
        prizeDescription: input.prizeDescription,
        prizeValidDays: input.prizeValidDays,
        prizeHandoverMethods: input.prizeHandoverMethods,
        terms: input.terms,
        opensAt: new Date(input.opensAt),
        closesAt: new Date(input.closesAt),
        seedCommitment: commitmentOf(seed),
        seedSecret: seed,
        createdBy: actorId,
      });
      await this.store.audit(tx, {
        competitionId: created.id,
        region: created.region,
        action: "created",
        actorKind: "business_user",
        actorRef: actorId,
        detail: { mode, jurisdiction: input.jurisdiction, seedCommitment: created.seedCommitment },
      });
      return created;
    });
    return toStudioCompetition(row, 0, null, null);
  }

  async listForBusiness(businessId: string): Promise<StudioCompetition[]> {
    const rows = await this.store.listForBusiness(businessId);
    return this.studioViews(rows);
  }

  async studioViews(rows: readonly CompetitionRow[]): Promise<StudioCompetition[]> {
    const ids = rows.map((r) => r.id);
    const [counts, draws] = await Promise.all([this.store.entryCounts(ids), this.store.draws(ids)]);
    const winners = await this.winnersOf(draws);
    return rows.map((row) =>
      toStudioCompetition(
        row,
        counts.get(row.id) ?? 0,
        draws.get(row.id) ?? null,
        winners.get(row.id) ?? null,
      ),
    );
  }

  private async winnersOf(draws: ReadonlyMap<string, DrawRow>): Promise<Map<string, EntryRow>> {
    const found = new Map<string, EntryRow>();
    for (const [id, draw] of draws) {
      if (draw.winnerEntryId === null) continue;
      const entry = await this.store.findEntry(this.store.pool, draw.winnerEntryId);
      if (entry !== null) found.set(id, entry);
    }
    return found;
  }

  async ownedBy(businessId: string, competitionId: string): Promise<CompetitionRow> {
    const row = await this.store.find(this.store.pool, competitionId);
    // GOD's draw on the house account is staff-run: its business sees none of it in Studio.
    if (row === null || row.businessId !== businessId || row.promoter !== "business")
      throw new CompetitionError("competition_not_found");
    return row;
  }

  async entriesForBusiness(businessId: string, competitionId: string) {
    await this.ownedBy(businessId, competitionId);
    const entries = await this.store.entriesForBusiness(competitionId, ENTRY_PAGE);
    return { entries: entries.map(toBusinessEntry) };
  }

  /** The business runs the draw once the competition has closed; GOD audits the record. */
  async draw(
    businessId: string,
    actorId: string,
    competitionId: string,
  ): Promise<StudioCompetition> {
    const now = this.now();
    const permitted = await this.store.grantedJurisdictions(businessId);
    const outcome = await this.store.transaction(async (tx) => {
      const row = await this.store.find(tx, competitionId, true);
      if (row === null || row.businessId !== businessId || row.promoter !== "business")
        throw new CompetitionError("competition_not_found");
      if (row.state !== "open") throw new CompetitionError("competition_already_drawn");
      if (row.closesAt > now) throw new CompetitionError("competition_not_closed");
      if (!mayDraw({ ...row, permitted, stagingEnabled: this.deps.stagingEnabled })) {
        throw new CompetitionError("competitions_not_permitted");
      }
      const winner = await runDraw(this.store, tx, row, { kind: "business_user", ref: actorId });
      if (winner !== null) await this.issuePrize(tx, row, winner, now);
      return { row: { ...row, state: "drawn" as const }, winner };
    });
    if (outcome.winner !== null) {
      const notice = await notifyMember(this.store.pool, {
        userId: outcome.winner.userId,
        category: "competition_won",
        dedupeKey: `competition:${outcome.row.id}`,
        args: { avatar: outcome.winner.member.avatarName, prize: outcome.row.prizeTitle },
        metadata: { competitionId: outcome.row.id, channel: "avatar" },
      });
      // The same words to the avatar's own address; a replayed notice mails nothing again.
      if (notice?.created === true) {
        await this.mailWinner(outcome.row, outcome.winner.userId, notice);
      }
      await this.store.audit(this.store.pool, {
        competitionId: outcome.row.id,
        region: outcome.row.region,
        action: "winner_notified",
        actorKind: "system",
        actorRef: "competition-draw",
        detail: { channel: "avatar_in_app_notice", entryId: outcome.winner.id },
      });
    }
    const [view] = await this.studioViews([outcome.row]);
    if (view === undefined) throw new CompetitionError("competition_not_found");
    return view;
  }

  private async mailWinner(
    row: CompetitionRow,
    userId: string,
    notice: { readonly title: string; readonly body: string },
  ): Promise<void> {
    const mailer = this.deps.avatarMailer;
    if (mailer === undefined) return;
    const names = await this.store.businessNames([row.businessId]);
    await mailer.send({
      userId,
      region: row.region,
      businessName: names.get(row.businessId) ?? "",
      subject: notice.title,
      body: notice.body,
      dedupeKey: `competition-won:${row.id}`,
    });
  }

  private async issuePrize(
    tx: PoolClient,
    row: CompetitionRow,
    winner: EntryRow,
    now: Date,
  ): Promise<void> {
    const holdingId = await issuePrizeHolding(tx, {
      competitionId: row.id,
      userId: winner.userId,
      region: row.region,
      businessId: row.businessId,
      title: row.prizeTitle,
      expiresAt: new Date(now.getTime() + row.prizeValidDays * 24 * 60 * 60 * 1000),
    });
    await this.store.audit(tx, {
      competitionId: row.id,
      region: row.region,
      action: "prize_issued",
      actorKind: "system",
      actorRef: "competition-draw",
      detail: { holdingKind: "prize", holdingId, entryId: winner.id },
    });
  }

  // --- members -------------------------------------------------------------------------------

  async listForMember(person: AvatarPerson): Promise<MemberCompetition[]> {
    const rows = await this.store.listForMembers(person.region, this.now());
    return this.memberViews(person.userId, rows);
  }

  async myEntries(person: AvatarPerson): Promise<MemberCompetition[]> {
    const ids = await this.store.myEntries(person.userId);
    const rows = (await this.store.findMany(ids)).filter((r) => r.region === person.region);
    return this.memberViews(person.userId, rows);
  }

  async memberViews(userId: string, rows: readonly CompetitionRow[]): Promise<MemberCompetition[]> {
    const ids = rows.map((r) => r.id);
    const [entries, draws, names] = await Promise.all([
      this.store.entriesOfUser(userId, ids),
      this.store.draws(ids),
      this.store.businessNames(rows.map((r) => r.businessId)),
    ]);
    return rows.map((row) =>
      toMemberCompetition(
        row,
        names.get(row.businessId) ?? "",
        entries.get(row.id) ?? null,
        draws.get(row.id) ?? null,
      ),
    );
  }

  async view(person: AvatarPerson, competitionId: string): Promise<MemberCompetition> {
    const row = await this.store.find(this.store.pool, competitionId);
    if (row === null || row.region !== person.region || row.state === "cancelled") {
      throw new CompetitionError("competition_not_found");
    }
    const [view] = await this.memberViews(person.userId, [row]);
    if (view === undefined) throw new CompetitionError("competition_not_found");
    // GOD's draw is shown only to a member it entered (by state, WP5-T3).
    if (row.promoter === "god" && !view.entered)
      throw new CompetitionError("competition_not_found");
    return view;
  }

  /** The entry form, filled from the avatar. Nothing here is typed by the member. */
  async entryForm(person: AvatarPerson, competitionId: string): Promise<CompetitionEntryForm> {
    const view = await this.view(person, competitionId);
    const avatar = await this.deps.avatars.view(person);
    const facing = toBusinessFacingMember(avatar);
    const now = this.now().getTime();
    const blockedReason = view.entered
      ? ("already_entered" as const)
      : Date.parse(view.opensAt) > now
        ? ("not_open_yet" as const)
        : view.state !== "open" || Date.parse(view.closesAt) <= now
          ? ("closed" as const)
          : null;
    return {
      competitionId,
      avatarName: avatar.name,
      email: avatar.email,
      phone: avatar.phone,
      poBox: avatar.poBox,
      contactVia:
        facing.avatarPhone !== null || facing.avatarPoBox !== null
          ? "avatar_contacts"
          : "avatar_email",
      canEnter: blockedReason === null,
      blockedReason,
    };
  }

  /** One tap: the avatar's business-facing snapshot becomes the entry. One per member. */
  async enter(person: AvatarPerson, competitionId: string): Promise<MemberCompetition> {
    const now = this.now();
    const avatar = await this.deps.avatars.view(person);
    const member = toBusinessFacingMember(avatar);
    await this.store.transaction(async (tx) => {
      const row = await this.store.find(tx, competitionId);
      // GOD's draw takes no tap entries: its auto-entry checks the member's state.
      if (
        row === null ||
        row.region !== person.region ||
        row.state === "cancelled" ||
        row.promoter !== "business"
      ) {
        throw new CompetitionError("competition_not_found");
      }
      if (row.opensAt > now) throw new CompetitionError("competition_not_open_yet");
      if (row.state !== "open" || row.closesAt <= now)
        throw new CompetitionError("competition_closed");
      const entry = await this.store.insertEntry(tx, {
        competitionId: row.id,
        region: row.region,
        userId: person.userId,
        member,
      });
      if (entry === null) throw new CompetitionError("competition_already_entered");
      await issueCompetitionEntryHolding(tx, {
        competitionId: row.id,
        entryId: entry.id,
        userId: person.userId,
        region: row.region,
        businessId: row.businessId,
        title: row.title,
        expiresAt: row.closesAt,
      });
      // The entry id, not the person: the audit outlives an erased member.
      await this.store.audit(tx, {
        competitionId: row.id,
        region: row.region,
        action: "entered",
        actorKind: "member",
        actorRef: entry.id,
        detail: {
          contactVia:
            member.avatarPhone !== null || member.avatarPoBox !== null
              ? "avatar_contacts"
              : "avatar_email",
        },
      });
    });
    return this.view(person, competitionId);
  }

  // --- GOD's audit ----------------------------------------------------------------------------

  /** GOD's audit list: every competition, whose it is, and who runs it. */
  async listAll(): Promise<StaffCompetition[]> {
    const rows = await this.store.listAll(200);
    const [views, names] = await Promise.all([
      this.studioViews(rows),
      this.store.businessNames(rows.map((r) => r.businessId)),
    ]);
    return views.map((view, i) => {
      const businessId = rows[i]?.businessId ?? "";
      return { ...view, businessId, businessName: names.get(businessId) ?? "" };
    });
  }

  async setPermit(input: {
    businessId: string;
    region: "AU" | "ID";
    jurisdiction: StudioCompetition["jurisdiction"];
    status: "granted" | "revoked";
    permitRef?: string | undefined;
    setBy: string;
  }): Promise<CompetitionPermit> {
    const stored = await this.store.setPermit({ ...input, permitRef: input.permitRef ?? null });
    return {
      businessId: input.businessId,
      region: input.region,
      jurisdiction: input.jurisdiction,
      status: input.status,
      permitRef: stored.permitRef,
      setAt: stored.setAt.toISOString(),
    };
  }

  async auditOf(competitionId: string) {
    const row = await this.store.find(this.store.pool, competitionId);
    if (row === null) throw new CompetitionError("competition_not_found");
    const [view] = await this.studioViews([row]);
    if (view === undefined) throw new CompetitionError("competition_not_found");
    const rows = await this.store.auditRows(competitionId);
    return {
      competition: view,
      businessId: row.businessId,
      rows: rows.map((r) => competitionAuditRowSchema.parse({ ...r, at: r.at.toISOString() })),
    };
  }
}

export interface StudioCompetitionAvailability {
  readonly mode: "staging_simulation" | "permitted" | null;
  readonly permittedJurisdictions: StudioCompetition["jurisdiction"][];
  readonly handoversAvailable: boolean;
  readonly messagesAvailable: boolean;
}
