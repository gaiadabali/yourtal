import { sql } from "drizzle-orm";
import {
  toBusinessFacingMember,
  type BusinessFacingMember,
} from "@yourtal/contracts/avatar/avatar";
import type { Region } from "@yourtal/contracts/region";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type { AvatarService } from "../../avatar/avatar.service";

type Tx = Parameters<Parameters<AppDb["transaction"]>[0]>[0];

export interface CompetitionEntryDelivery {
  readonly userId: string;
  readonly region: Region;
  readonly campaignId: string;
  readonly lineNo: number;
  /** Null on a line saved before WP5: it names no draw, so it enters none. */
  readonly competitionId: string | null;
  readonly now: Date;
}

/**
 * WP5-T2: a basket `competition_entry` line enters the member in a real draw, by the same rules
 * as `CompetitionService.enter` (same region, open, between opens and closes, one per member),
 * and writes the holding under `competition-entry:<competition>:<entry>` so the draw retires it.
 * Answers true only when a new entry was made. Anything else is a quiet no-op: a closed or
 * cancelled competition, a member who already entered, a line that names none. A member is
 * never given a holding that no draw will read.
 */
export async function deliverCompetitionEntry(
  tx: Tx,
  avatars: Pick<AvatarService, "view">,
  input: CompetitionEntryDelivery,
): Promise<boolean> {
  if (input.competitionId === null) return false;
  const found = await tx.execute<{
    id: string;
    business_id: string;
    region: string;
    title: string;
    opens_at: Date;
    closes_at: Date;
    state: string;
  }>(sql`SELECT id, business_id::text AS business_id, region, title, opens_at, closes_at, state
           FROM competition.competition WHERE id = ${input.competitionId}`);
  const competition = found.rows[0];
  if (
    competition === undefined ||
    competition.region !== input.region ||
    competition.state !== "open" ||
    new Date(competition.opens_at) > input.now ||
    new Date(competition.closes_at) <= input.now
  ) {
    return false;
  }
  // Same person as `enter`: an adult member in good standing, who has just completed a view.
  const member: BusinessFacingMember = toBusinessFacingMember(
    await avatars.view({ userId: input.userId, region: input.region, adult: true, onHold: false }),
  );
  const entry = await tx.execute<{ id: string }>(sql`
    INSERT INTO competition.entry (competition_id, region, user_id, avatar_name, avatar_email, avatar_phone, avatar_po_box)
    VALUES (${competition.id}, ${input.region}, ${input.userId}, ${member.avatarName}, ${member.avatarEmail},
            ${member.avatarPhone}, ${member.avatarPoBox})
    ON CONFLICT (competition_id, user_id) DO NOTHING
    RETURNING id`);
  const entryId = entry.rows[0]?.id;
  if (entryId === undefined) return false;

  const ref = `competition-entry:${competition.id}:${entryId}`;
  const title = competition.title.slice(0, 80);
  const holding = await tx.execute<{ id: string }>(sql`
    INSERT INTO reward.holding (user_id, region, kind, campaign_id, line_no, business_id, title, quantity, expires_at, external_ref)
    VALUES (${input.userId}, ${input.region}, 'competition_entry', ${input.campaignId}, ${input.lineNo},
            ${competition.business_id}, ${title}, 1, ${new Date(competition.closes_at)}, ${ref})
    ON CONFLICT (external_ref) DO NOTHING
    RETURNING id`);
  await tx.execute(sql`
    INSERT INTO reward.holding_event (user_id, region, item_kind, holding_id, title, quantity, event, external_ref)
    VALUES (${input.userId}, ${input.region}, 'competition_entry', ${holding.rows[0]?.id ?? null}, ${title}, 1, 'earned', ${`earned:${ref}`})
    ON CONFLICT (external_ref) DO NOTHING`);
  // The entry id, not the person: the audit outlives an erased member.
  await tx.execute(sql`
    INSERT INTO competition.audit (competition_id, region, action, actor_kind, actor_ref, detail)
    VALUES (${competition.id}, ${input.region}, 'entered', 'member', ${entryId},
            ${JSON.stringify({
              via: "basket",
              campaignId: input.campaignId,
              contactVia:
                member.avatarPhone !== null || member.avatarPoBox !== null
                  ? "avatar_contacts"
                  : "avatar_email",
            })}::jsonb)`);
  return true;
}
