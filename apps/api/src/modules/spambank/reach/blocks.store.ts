import type { Pool, PoolClient } from "pg";
import type {
  MemberSender,
  SenderBlockStatus,
  StaffSenderBlock,
  VoteRefusal,
} from "@yourtal/contracts/spambank/reach";
import type { MailboxRow, Queryable } from "../ingest/db";
import { loadRule, voidOpenInvoices } from "./invoices.store";
import { flooredCount, reachesThreshold } from "./rules";

/**
 * Group blocking: members who received mail from a sender vote to shut it out; at the region's threshold
 * (never below the privacy floor) the sender is blocked for every member in that region, its open invoices
 * are voided and its new mail goes to Spam. Staff alone lift a block, after an appeal or on their own.
 *
 * Abuse guards, all here and in the database:
 * - one vote per member per sender (primary key), so one member cannot brigade;
 * - a member may only vote on a sender that actually mailed them (a `lead_sighting` row);
 * - at most `votes_per_day` votes per member in 24 hours (counted from the audit trail);
 * - every vote, refusal, block, appeal and decision is written to the append-only audit trail.
 */

type Region = MailboxRow["region"];

export type VoteOutcome =
  | {
      readonly ok: true;
      readonly status: SenderBlockStatus;
      readonly myVote: boolean;
      readonly votes: number | null;
    }
  | { readonly ok: false; readonly refusal: VoteRefusal };

async function event(
  db: Queryable,
  row: {
    region: Region;
    orgDomain: string;
    kind: string;
    actorKind: "member" | "sender" | "staff" | "system";
    actorMailbox?: string;
    actorStaff?: string;
    detail?: string;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO spambank.sender_block_event (region, org_domain, kind, actor_kind, actor_mailbox, actor_staff, detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      row.region,
      row.orgDomain,
      row.kind,
      row.actorKind,
      row.actorMailbox ?? null,
      row.actorStaff ?? null,
      row.detail?.slice(0, 500) ?? null,
    ],
  );
}

async function countVotes(db: Queryable, region: Region, orgDomain: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>(
    "SELECT count(*) AS n FROM spambank.sender_block_vote WHERE region = $1 AND org_domain = $2",
    [region, orgDomain],
  );
  return Number(rows[0]?.n ?? 0);
}

async function inTransaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  let broken = false;
  try {
    await db.query("BEGIN");
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    broken = true;
    await db.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    db.release(broken);
  }
}

export async function castVote(
  pool: Pool,
  mailbox: Pick<MailboxRow, "id" | "region">,
  orgDomain: string,
  now: Date,
): Promise<VoteOutcome> {
  return inTransaction(pool, async (db) => {
    const rule = await loadRule(db, mailbox.region);
    const mailed = await db.query(
      "SELECT 1 FROM spambank.lead_sighting WHERE region = $1 AND org_domain = $2 AND mailbox_id = $3",
      [mailbox.region, orgDomain, mailbox.id],
    );
    if ((mailed.rowCount ?? 0) === 0) return { ok: false, refusal: "not_a_sender_of_yours" };

    await db.query(
      `INSERT INTO spambank.sender_block (region, org_domain) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [mailbox.region, orgDomain],
    );
    // The sender's row is the lock: two votes for one sender count in turn.
    const locked = await db.query<{ status: SenderBlockStatus }>(
      "SELECT status FROM spambank.sender_block WHERE region = $1 AND org_domain = $2 FOR UPDATE",
      [mailbox.region, orgDomain],
    );
    const status = locked.rows[0]?.status ?? "watch";
    if (status === "blocked" || status === "appealed")
      return { ok: false, refusal: "already_blocked" };

    const already = await db.query(
      "SELECT 1 FROM spambank.sender_block_vote WHERE region = $1 AND org_domain = $2 AND mailbox_id = $3",
      [mailbox.region, orgDomain, mailbox.id],
    );
    if ((already.rowCount ?? 0) === 0) {
      const today = await db.query<{ n: string }>(
        `SELECT count(*) AS n FROM spambank.sender_block_event
          WHERE actor_mailbox = $1 AND kind = 'vote_cast' AND created_at > $2::timestamptz - interval '24 hours'`,
        [mailbox.id, now],
      );
      if (Number(today.rows[0]?.n ?? 0) >= rule.votesPerDay) {
        await event(db, {
          region: mailbox.region,
          orgDomain,
          kind: "vote_refused",
          actorKind: "member",
          actorMailbox: mailbox.id,
          detail: "daily_vote_limit",
        });
        return { ok: false, refusal: "daily_vote_limit" };
      }
      await db.query(
        `INSERT INTO spambank.sender_block_vote (region, org_domain, mailbox_id, created_at) VALUES ($1, $2, $3, $4)`,
        [mailbox.region, orgDomain, mailbox.id, now],
      );
      await event(db, {
        region: mailbox.region,
        orgDomain,
        kind: "vote_cast",
        actorKind: "member",
        actorMailbox: mailbox.id,
      });
    }

    const votes = await countVotes(db, mailbox.region, orgDomain);
    let next: SenderBlockStatus = status;
    if (reachesThreshold(votes, rule)) {
      next = "blocked";
      await db.query(
        `UPDATE spambank.sender_block SET status = 'blocked', blocked_at = $3, threshold_at_block = $4
          WHERE region = $1 AND org_domain = $2`,
        [mailbox.region, orgDomain, now, rule.blockThreshold],
      );
      const voided = await voidOpenInvoices(db, mailbox.region, orgDomain, "sender_blocked");
      await event(db, {
        region: mailbox.region,
        orgDomain,
        kind: "blocked",
        actorKind: "system",
        detail: `threshold ${String(rule.blockThreshold)} reached; ${String(voided)} open invoices voided`,
      });
    }
    return { ok: true, status: next, myVote: true, votes: flooredCount(votes, rule.privacyFloor) };
  });
}

/** Withdrawing a vote never lifts a block already in force: only staff do that. */
export async function withdrawVote(
  pool: Pool,
  mailbox: Pick<MailboxRow, "id" | "region">,
  orgDomain: string,
): Promise<VoteOutcome> {
  return inTransaction(pool, async (db) => {
    const rule = await loadRule(db, mailbox.region);
    const removed = await db.query(
      "DELETE FROM spambank.sender_block_vote WHERE region = $1 AND org_domain = $2 AND mailbox_id = $3",
      [mailbox.region, orgDomain, mailbox.id],
    );
    if ((removed.rowCount ?? 0) > 0) {
      await event(db, {
        region: mailbox.region,
        orgDomain,
        kind: "vote_withdrawn",
        actorKind: "member",
        actorMailbox: mailbox.id,
      });
    }
    const { rows } = await db.query<{ status: SenderBlockStatus }>(
      "SELECT status FROM spambank.sender_block WHERE region = $1 AND org_domain = $2",
      [mailbox.region, orgDomain],
    );
    const votes = await countVotes(db, mailbox.region, orgDomain);
    return {
      ok: true,
      status: rows[0]?.status ?? "watch",
      myVote: false,
      votes: flooredCount(votes, rule.privacyFloor),
    };
  });
}

/** Senders that mailed this member (newest first), with the group's state and this member's vote. */
export async function memberSenders(
  db: Queryable,
  mailbox: Pick<MailboxRow, "id" | "region">,
): Promise<{ items: MemberSender[]; votesLeftToday: number; privacyFloor: number }> {
  const rule = await loadRule(db, mailbox.region);
  const { rows } = await db.query<{
    org_domain: string;
    last_seen_at: Date;
    status: SenderBlockStatus | null;
    my_vote: boolean;
    votes: string;
  }>(
    `SELECT s.org_domain, s.last_seen_at, b.status,
            EXISTS (SELECT 1 FROM spambank.sender_block_vote v
                     WHERE v.region = s.region AND v.org_domain = s.org_domain AND v.mailbox_id = s.mailbox_id) AS my_vote,
            (SELECT count(*) FROM spambank.sender_block_vote v
              WHERE v.region = s.region AND v.org_domain = s.org_domain) AS votes
       FROM spambank.lead_sighting s
       LEFT JOIN spambank.sender_block b ON b.region = s.region AND b.org_domain = s.org_domain
      WHERE s.mailbox_id = $1 AND s.region = $2
      ORDER BY s.last_seen_at DESC LIMIT 200`,
    [mailbox.id, mailbox.region],
  );
  const used = await db.query<{ n: string }>(
    `SELECT count(*) AS n FROM spambank.sender_block_event
      WHERE actor_mailbox = $1 AND kind = 'vote_cast' AND created_at > now() - interval '24 hours'`,
    [mailbox.id],
  );
  return {
    privacyFloor: rule.privacyFloor,
    votesLeftToday: Math.max(0, rule.votesPerDay - Number(used.rows[0]?.n ?? 0)),
    items: rows.map((row) => ({
      senderDomain: row.org_domain,
      status: row.status ?? "watch",
      myVote: row.my_vote,
      votes: flooredCount(Number(row.votes), rule.privacyFloor),
      lastSeenAt: row.last_seen_at.toISOString(),
    })),
  };
}

/** Whether the sender is blocked (or under appeal) in any region, and whether an appeal is pending. */
export async function senderBlockState(
  db: Queryable,
  orgDomain: string,
): Promise<{ blocked: boolean; appealOpen: boolean }> {
  const { rows } = await db.query<{ status: SenderBlockStatus }>(
    "SELECT status FROM spambank.sender_block WHERE org_domain = $1",
    [orgDomain],
  );
  return {
    blocked: rows.some((r) => r.status === "blocked" || r.status === "appealed"),
    appealOpen: rows.some((r) => r.status === "appealed"),
  };
}

/** The sender asks staff to lift a block. The block stays in force while staff review it. */
export async function fileAppeal(
  pool: Pool,
  orgDomain: string,
  appeal: { readonly contactEmail: string; readonly reason: string },
  now: Date,
): Promise<"filed" | "not_blocked"> {
  return inTransaction(pool, async (db) => {
    const { rows } = await db.query<{ region: Region }>(
      `UPDATE spambank.sender_block
          SET status = 'appealed', appeal_contact = $2, appeal_reason = $3, appealed_at = $4
        WHERE org_domain = $1 AND status IN ('blocked', 'appealed')
        RETURNING region`,
      [orgDomain, appeal.contactEmail, appeal.reason, now],
    );
    for (const row of rows) {
      await event(db, { region: row.region, orgDomain, kind: "appeal_filed", actorKind: "sender" });
    }
    return rows.length > 0 ? "filed" : "not_blocked";
  });
}

export async function staffBlocks(db: Queryable, region: Region): Promise<StaffSenderBlock[]> {
  const { rows } = await db.query<{
    org_domain: string;
    status: SenderBlockStatus;
    votes: string;
    blocked_at: Date | null;
    threshold_at_block: number | null;
    appeal_contact: string | null;
    appeal_reason: string | null;
    appealed_at: Date | null;
    decided_at: Date | null;
    decision_reason: string | null;
  }>(
    `SELECT b.org_domain, b.status, b.blocked_at, b.threshold_at_block, b.appeal_contact, b.appeal_reason,
            b.appealed_at, b.decided_at, b.decision_reason,
            (SELECT count(*) FROM spambank.sender_block_vote v
              WHERE v.region = b.region AND v.org_domain = b.org_domain) AS votes
       FROM spambank.sender_block b
      WHERE b.region = $1 AND b.status <> 'watch'
      ORDER BY (b.status = 'appealed') DESC, b.blocked_at DESC NULLS LAST LIMIT 500`,
    [region],
  );
  return rows.map((row) => ({
    senderDomain: row.org_domain,
    status: row.status,
    votes: Number(row.votes),
    blockedAt: row.blocked_at?.toISOString() ?? null,
    thresholdAtBlock: row.threshold_at_block,
    appealContact: row.appeal_contact,
    appealReason: row.appeal_reason,
    appealedAt: row.appealed_at?.toISOString() ?? null,
    decidedAt: row.decided_at?.toISOString() ?? null,
    decisionReason: row.decision_reason,
  }));
}

/**
 * Staff decide a block: `lift` reopens the sender to invoices and clears the votes (the group starts
 * over), `uphold` keeps it blocked and closes the appeal.
 */
export async function decideBlock(
  pool: Pool,
  input: {
    readonly region: Region;
    readonly orgDomain: string;
    readonly outcome: "lift" | "uphold";
    readonly staffId: string;
    readonly reason: string;
    readonly now: Date;
  },
): Promise<"decided" | "not_found"> {
  return inTransaction(pool, async (db) => {
    const next = input.outcome === "lift" ? "lifted" : "blocked";
    const updated = await db.query(
      `UPDATE spambank.sender_block
          SET status = $3, decided_by = $4, decided_at = $5, decision_reason = $6
        WHERE region = $1 AND org_domain = $2 AND status IN ('blocked', 'appealed')`,
      [input.region, input.orgDomain, next, input.staffId, input.now, input.reason],
    );
    if ((updated.rowCount ?? 0) === 0) return "not_found";
    if (input.outcome === "lift") {
      await db.query(
        "DELETE FROM spambank.sender_block_vote WHERE region = $1 AND org_domain = $2",
        [input.region, input.orgDomain],
      );
    }
    await event(db, {
      region: input.region,
      orgDomain: input.orgDomain,
      kind: input.outcome === "lift" ? "lifted" : "appeal_upheld",
      actorKind: "staff",
      actorStaff: input.staffId,
      detail: input.reason,
    });
    return "decided";
  });
}
