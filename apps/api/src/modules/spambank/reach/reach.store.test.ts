import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordLead } from "../ingest/leads";
import { RUN, deleteMailboxes, insertMailbox, testPool } from "../ingest/test-support";
import type { MailboxFixture } from "../ingest/test-support";
import {
  castVote,
  decideBlock,
  fileAppeal,
  memberSenders,
  senderBlockState,
  withdrawVote,
} from "./blocks.store";
import {
  expireDue,
  issueInvoice,
  listMemberInvoices,
  loadRule,
  memberEarnings,
  memberPrice,
  payInvoice,
  pendingReleases,
  senderInvoices,
  setMemberPrice,
} from "./invoices.store";
import { SimulatedReachPaymentProvider } from "./simulated-payments";

/**
 * Pay-to-reach and group blocking against real Postgres: the seeded rules, invoices, the simulated payment
 * state machine with its wallet credit, expiry, the vote guards and the staff decision. Domains carry this
 * run's token so parallel test files never meet.
 */
const SUFFIX = `ptr${RUN}.test`;
const domain = (name: string): string => `${name}.${SUFFIX}`;
const pool = testPool();
let owner: Pool;
const boxes: MailboxFixture[] = [];
const provider = new SimulatedReachPaymentProvider("dev");
const key = (n: number): string => `k${RUN}${String(n).padStart(4, "0")}`.padEnd(20, "x");

async function sighting(box: MailboxFixture, org: string): Promise<void> {
  await recordLead(pool, box, {
    orgDomain: org,
    fromAddress: `news@${org}`,
    displayName: "Deals",
    subject: "Sale",
    hasListUnsubscribe: true,
    seenAt: new Date(),
  });
}

beforeAll(async () => {
  const ownerUrl = process.env["DATABASE_OWNER_URL"];
  if (ownerUrl === undefined) throw new Error("DATABASE_OWNER_URL must be set");
  owner = new Pool({ connectionString: ownerUrl, max: 2 });
  for (let i = 0; i < 27; i += 1) boxes.push(await insertMailbox(pool, { region: "AU" }));
  boxes.push(await insertMailbox(pool, { region: "ID" }));
});

afterAll(async () => {
  const users = boxes.map((b) => b.user_id);
  await owner.query("DELETE FROM reward.cash_sim_entry WHERE user_id = ANY($1::text[])", [users]);
  await deleteMailboxes(
    pool,
    boxes.map((b) => b.id),
  );
  await owner.query("DELETE FROM spambank.sender_block_event WHERE org_domain LIKE $1", [
    `%.${SUFFIX}`,
  ]);
  await owner.query("DELETE FROM spambank.sender_block WHERE org_domain LIKE $1", [`%.${SUFFIX}`]);
  await owner.query("DELETE FROM spambank.lead WHERE org_domain LIKE $1", [`%.${SUFFIX}`]);
  await owner.end();
  await pool.end();
});

const member = (): MailboxFixture => {
  const box = boxes[0];
  if (box === undefined) throw new Error("no fixture");
  return box;
};

describe("rules and prices", () => {
  it("seeds a rule per region with a privacy floor of at least 10", async () => {
    const au = await loadRule(pool, "AU");
    const id = await loadRule(pool, "ID");
    expect(au.currency).toBe("AUD");
    expect(id.currency).toBe("IDR");
    expect(au.privacyFloor).toBeGreaterThanOrEqual(10);
    expect(au.blockThreshold).toBeGreaterThanOrEqual(au.privacyFloor);
  });

  it("uses the default until the member sets a price", async () => {
    const rule = await loadRule(pool, "AU");
    const box = boxes[1];
    if (box === undefined) throw new Error("fixture");
    expect(await memberPrice(pool, box.id, rule)).toEqual({
      amountMinor: rule.defaultMinor,
      isDefault: true,
    });
    await setMemberPrice(pool, box, rule, 250, new Date());
    expect(await memberPrice(pool, box.id, rule)).toEqual({ amountMinor: 250, isDefault: false });
  });

  it("refuses an AUD price on an ID mailbox (the database checks the currency)", async () => {
    const idBox = boxes[27];
    if (idBox === undefined) throw new Error("fixture");
    const au = await loadRule(pool, "AU");
    await expect(setMemberPrice(pool, idBox, au, 100, new Date())).rejects.toThrow();
  });
});

describe("invoices and the simulated payment", () => {
  it("issues one invoice per message, at the member's price", async () => {
    const now = new Date();
    const first = await issueInvoice(pool, {
      mailbox: member(),
      emailId: "m-1",
      orgDomain: domain("shop"),
      now,
    });
    const again = await issueInvoice(pool, {
      mailbox: member(),
      emailId: "m-1",
      orgDomain: domain("shop"),
      now,
    });
    expect(first.created).toBe(true);
    expect(again.created).toBe(false);
    expect(again.ref).toBe(first.ref);
    expect(first.status).toBe("open");
    expect((await senderInvoices(pool, domain("shop"))).map((i) => i.ref)).toContain(first.ref);
  });

  it("pays once, credits the wallet once, and answers a retry with already_paid", async () => {
    const now = new Date();
    const invoice = await issueInvoice(pool, {
      mailbox: member(),
      emailId: "m-2",
      orgDomain: domain("shop"),
      now,
    });
    const pay = { orgDomain: domain("shop"), ref: invoice.ref, provider, now };
    expect(await payInvoice(pool, { ...pay, idempotencyKey: key(1) })).toBe("paid");
    expect(await payInvoice(pool, { ...pay, idempotencyKey: key(1) })).toBe("already_paid");
    expect(await payInvoice(pool, { ...pay, idempotencyKey: key(2) })).toBe("already_paid");

    const credits = await pool.query<{ amount_minor: string; kind: string; currency: string }>(
      "SELECT amount_minor, kind, currency FROM reward.cash_sim_entry WHERE external_ref = $1",
      [`spambank-reach:${invoice.id}`],
    );
    expect(credits.rows).toEqual([
      { amount_minor: String(invoice.amountMinor), kind: "earn", currency: "AUD" },
    ]);
    const earnings = await memberEarnings(pool, member().id);
    expect(earnings.paidInvoices).toBeGreaterThanOrEqual(1);
    expect((await pendingReleases(pool)).map((r) => r.invoiceId)).toContain(invoice.id);
    const mine = await listMemberInvoices(pool, member().id);
    expect(mine.find((i) => i.ref === invoice.ref)?.status).toBe("paid");
  });

  it("refuses a reference under another domain", async () => {
    const invoice = await issueInvoice(pool, {
      mailbox: member(),
      emailId: "m-3",
      orgDomain: domain("shop"),
      now: new Date(),
    });
    expect(
      await payInvoice(pool, {
        orgDomain: domain("other"),
        ref: invoice.ref,
        idempotencyKey: key(3),
        provider,
        now: new Date(),
      }),
    ).toBe("not_found");
  });

  it("leaves the invoice open when the charge fails", async () => {
    const failing = new SimulatedReachPaymentProvider("dev", () => ({
      ok: false,
      code: "declined",
    }));
    const invoice = await issueInvoice(pool, {
      mailbox: member(),
      emailId: "m-4",
      orgDomain: domain("shop"),
      now: new Date(),
    });
    const pay = { orgDomain: domain("shop"), ref: invoice.ref, now: new Date() };
    expect(await payInvoice(pool, { ...pay, idempotencyKey: key(4), provider: failing })).toBe(
      "failed",
    );
    expect(await payInvoice(pool, { ...pay, idempotencyKey: key(5), provider })).toBe("paid");
  });

  it("expires unpaid invoices; an expired one cannot be paid", async () => {
    const issued = new Date(Date.now() - 200 * 3_600_000);
    const invoice = await issueInvoice(pool, {
      mailbox: member(),
      emailId: "m-5",
      orgDomain: domain("late"),
      now: issued,
    });
    expect(await expireDue(pool, new Date())).toBeGreaterThanOrEqual(1);
    expect(
      await payInvoice(pool, {
        orgDomain: domain("late"),
        ref: invoice.ref,
        idempotencyKey: key(6),
        provider,
        now: new Date(),
      }),
    ).toBe("expired");
  });

  it("will not let any query move a paid invoice back (database trigger)", async () => {
    const invoice = await issueInvoice(pool, {
      mailbox: member(),
      emailId: "m-6",
      orgDomain: domain("shop"),
      now: new Date(),
    });
    await payInvoice(pool, {
      orgDomain: domain("shop"),
      ref: invoice.ref,
      idempotencyKey: key(7),
      provider,
      now: new Date(),
    });
    await expect(
      pool.query(
        "UPDATE spambank.reach_invoice SET status = 'open', paid_at = NULL WHERE id = $1",
        [invoice.id],
      ),
    ).rejects.toThrow();
  });
});

describe("group blocking", () => {
  it("only lets a member vote on a sender that mailed them, once", async () => {
    const box = member();
    expect(await castVote(pool, box, domain("never"), new Date())).toEqual({
      ok: false,
      refusal: "not_a_sender_of_yours",
    });
    await sighting(box, domain("loud"));
    const first = await castVote(pool, box, domain("loud"), new Date());
    const second = await castVote(pool, box, domain("loud"), new Date());
    expect(first).toMatchObject({ ok: true, myVote: true, status: "watch", votes: null });
    expect(second).toMatchObject({ ok: true, myVote: true, status: "watch", votes: null });
    const count = await pool.query<{ n: string }>(
      "SELECT count(*) AS n FROM spambank.sender_block_vote WHERE org_domain = $1",
      [domain("loud")],
    );
    expect(count.rows[0]?.n).toBe("1");
    const senders = await memberSenders(pool, box);
    expect(senders.items.find((s) => s.senderDomain === domain("loud"))).toMatchObject({
      myVote: true,
      votes: null,
    });
    const withdrawn = await withdrawVote(pool, box, domain("loud"));
    expect(withdrawn).toMatchObject({ ok: true, myVote: false });
  });

  it("caps votes per member per day", async () => {
    const box = boxes[26];
    if (box === undefined) throw new Error("fixture");
    const rule = await loadRule(pool, "AU");
    for (let i = 0; i < rule.votesPerDay; i += 1) {
      await sighting(box, domain(`cap${String(i)}`));
      expect(await castVote(pool, box, domain(`cap${String(i)}`), new Date())).toMatchObject({
        ok: true,
      });
    }
    await sighting(box, domain("capx"));
    expect(await castVote(pool, box, domain("capx"), new Date())).toEqual({
      ok: false,
      refusal: "daily_vote_limit",
    });
  });

  it("shuts a sender out at the threshold, voids its open invoices, and staff can lift it", async () => {
    const rule = await loadRule(pool, "AU");
    const spammer = domain("spammy");
    const voters = boxes.slice(0, rule.blockThreshold);
    const open = await issueInvoice(pool, {
      mailbox: member(),
      emailId: "m-spam",
      orgDomain: spammer,
      now: new Date(),
    });
    let last;
    for (const box of voters) {
      await sighting(box, spammer);
      last = await castVote(pool, box, spammer, new Date());
    }
    expect(last).toMatchObject({ ok: true, status: "blocked", votes: rule.blockThreshold });
    expect(await senderBlockState(pool, spammer)).toEqual({ blocked: true, appealOpen: false });
    const voided = await pool.query<{ status: string; void_reason: string }>(
      "SELECT status, void_reason FROM spambank.reach_invoice WHERE id = $1",
      [open.id],
    );
    expect(voided.rows[0]).toEqual({ status: "void", void_reason: "sender_blocked" });
    expect(
      await payInvoice(pool, {
        orgDomain: spammer,
        ref: open.ref,
        idempotencyKey: key(8),
        provider,
        now: new Date(),
      }),
    ).toBe("void");

    expect(
      await fileAppeal(
        pool,
        spammer,
        { contactEmail: "legal@spammy.test", reason: "x".repeat(25) },
        new Date(),
      ),
    ).toBe("filed");
    expect(await senderBlockState(pool, spammer)).toEqual({ blocked: true, appealOpen: true });
    expect(
      await decideBlock(pool, {
        region: "AU",
        orgDomain: spammer,
        outcome: "lift",
        staffId: "staff-1",
        reason: "Sender fixed its list",
        now: new Date(),
      }),
    ).toBe("decided");
    expect(await senderBlockState(pool, spammer)).toEqual({ blocked: false, appealOpen: false });

    const trail = await pool.query<{ kind: string }>(
      "SELECT kind FROM spambank.sender_block_event WHERE org_domain = $1 ORDER BY id",
      [spammer],
    );
    const kinds = trail.rows.map((r) => r.kind);
    expect(kinds).toContain("blocked");
    expect(kinds).toContain("appeal_filed");
    expect(kinds.at(-1)).toBe("lifted");
  });

  it("keeps regions apart: an AU block does not shut the sender out in ID", async () => {
    const shared = domain("spammy");
    const idBox = boxes[27];
    if (idBox === undefined) throw new Error("fixture");
    await sighting(idBox, shared);
    expect(await castVote(pool, idBox, shared, new Date())).toMatchObject({
      ok: true,
      status: "watch",
    });
  });
});
