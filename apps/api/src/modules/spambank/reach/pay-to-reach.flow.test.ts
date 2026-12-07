import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OWNER_URL } from "../../../../../../packages/db/src/database-urls";
import { newsletterFrom } from "../classify/fixtures/sender-fixtures";
import {
  CLASSIFY,
  RUN,
  account,
  deleteMailboxes,
  fakeDriver,
  insertMailbox,
  rawEmail,
  testPool,
} from "../ingest/test-support";
import type { SendOutcome, SystemMailer } from "../autoreply/mailer";
import { runAutoreply } from "../autoreply/run-autoreply";
import type { AutoreplyDeps } from "../autoreply/run-autoreply";
import { payInvoice } from "./invoices.store";
import { releasePaid } from "./move";
import { reachSig } from "./rules";
import { SimulatedReachPaymentProvider } from "./simulated-payments";

/**
 * The whole pay-to-reach loop through the auto-reply job against the real schema and a scripted Stalwart:
 * a qualifying newsletter is held in Junk under an invoice and the sender gets the invoice-style notice;
 * paying (simulated) credits the member's wallet and the release moves the message to the Inbox; a sender
 * the group shut out goes to Spam with no notice.
 */

const KEY = "p".repeat(43);
let pool: Pool;
let owner: Pool;
const boxes: string[] = [];
const domains: string[] = [];
const days: string[] = [];
let n = 0;

class FakeMailer implements SystemMailer {
  readonly fromAddress = "reply@spambank.yourtal.gaiada.com";
  readonly sent: { raw: string; to: readonly string[] }[] = [];
  prepare(): Promise<void> {
    return Promise.resolve();
  }
  send(raw: string, to: readonly string[]): Promise<SendOutcome> {
    this.sent.push({ raw, to });
    return Promise.resolve({ ok: true, emailId: `E${String(this.sent.length)}` });
  }
}

function fresh(): { domain: string; now: Date } {
  n += 1;
  const domain = `ptr${RUN}f${String(n)}.com.au`;
  domains.push(domain);
  const now = new Date(
    Date.UTC(2093, 0, 1, 12) + (Number.parseInt(RUN.slice(-3), 36) % 200) * 864e6 + n * 864e5,
  );
  days.push(now.toISOString().slice(0, 10));
  return { domain, now };
}

beforeAll(() => {
  pool = testPool();
  owner = new Pool({ connectionString: OWNER_URL, max: 2 });
});

afterAll(async () => {
  const users = await pool.query<{ user_id: string }>(
    "SELECT user_id FROM spambank.mailbox WHERE id = ANY($1::uuid[])",
    [boxes],
  );
  await owner.query("DELETE FROM reward.cash_sim_entry WHERE user_id = ANY($1::text[])", [
    users.rows.map((r) => r.user_id),
  ]);
  await owner.query("DELETE FROM spambank.autoreply WHERE org_domain = ANY($1)", [domains]);
  await owner.query("DELETE FROM spambank.autoreply_domain WHERE org_domain = ANY($1)", [domains]);
  await owner.query("DELETE FROM spambank.autoreply_day WHERE day = ANY($1::date[])", [days]);
  await owner.query("DELETE FROM spambank.sender_block WHERE org_domain = ANY($1)", [domains]);
  await deleteMailboxes(pool, boxes);
  await pool.end();
  await owner.end();
});

async function setup(folder: "junk" | "inbox") {
  const box = await insertMailbox(pool);
  boxes.push(box.id);
  const script = account();
  const driver = fakeDriver(script);
  const mailer = new FakeMailer();
  const { domain, now } = fresh();
  const id = `M${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const receivedAt = new Date(now.getTime() - 60_000);
  script.emails[id] = {
    ...rawEmail({ id, in: [folder], receivedAt, sender: newsletterFrom(`news@${domain}`) }),
    messageId: [`${id}@mail.example`],
    references: [],
  };
  await pool.query(
    `INSERT INTO spambank.ingested_message
       (mailbox_id, email_id, received_at, folder, bulk, dmarc_pass, from_org_domain, autoreply_decision, processed_at)
     VALUES ($1, $2, $3, $4, true, true, $5, 'queued', $6)`,
    [box.id, id, receivedAt, folder, domain, now],
  );
  const deps: AutoreplyDeps = {
    pool,
    driver,
    mailer,
    classify: CLASSIFY,
    settings: {
      mode: "live",
      replyDomain: "spambank.yourtal.gaiada.com",
      optoutKey: KEY,
      publicOrigin: "https://yourtal.gaiada.com",
      abn: null,
      contactEmail: "hello@god.gaiada.com",
      payToReach: "simulated",
    },
    now: () => now,
    log: () => undefined,
  };
  return { box, script, driver, mailer, domain, now, id, deps };
}

function folders(email: Record<string, unknown> | undefined): string[] {
  const ids = (email?.["mailboxIds"] ?? {}) as Record<string, boolean>;
  return Object.keys(ids).filter((k) => ids[k]);
}

describe("pay-to-reach through the auto-reply job", () => {
  it("holds the message in Junk, invoices it, sends the notice; payment credits and releases it", async () => {
    const w = await setup("inbox");
    expect(await runAutoreply(w.deps, { mailboxId: w.box.id, emailId: w.id })).toEqual({
      status: "decided",
      decision: "sent",
    });
    expect(folders(w.script.emails[w.id])).toEqual(["junk"]);

    const { rows } = await pool.query<{ ref: string; status: string; amount_minor: string }>(
      "SELECT ref, status, amount_minor FROM spambank.reach_invoice WHERE mailbox_id = $1 AND email_id = $2",
      [w.box.id, w.id],
    );
    const invoice = rows[0];
    expect(invoice?.status).toBe("open");

    expect(w.mailer.sent).toHaveLength(1);
    const raw = w.mailer.sent[0]?.raw ?? "";
    expect(raw).toContain(`Subject: Price to open your message (${invoice?.ref ?? ""})`);
    expect(raw.replace(/=\r\n/g, "")).toContain(
      `/spambank/pay/${w.domain}/${reachSig(KEY, w.domain)}`,
    );
    expect(raw).not.toContain(w.box.address);

    const provider = new SimulatedReachPaymentProvider("dev");
    expect(
      await payInvoice(pool, {
        orgDomain: w.domain,
        ref: invoice?.ref ?? "",
        idempotencyKey: `flow${RUN}aaaaaaaaaaaa`,
        provider,
        now: w.now,
      }),
    ).toBe("paid");
    const credit = await pool.query<{ amount_minor: string; label: string | null }>(
      `SELECT c.amount_minor, c.label FROM reward.cash_sim_entry c
         JOIN spambank.reach_invoice i ON c.external_ref = 'spambank-reach:' || i.id::text
        WHERE i.mailbox_id = $1`,
      [w.box.id],
    );
    expect(credit.rows.map((r) => r.amount_minor)).toEqual([invoice?.amount_minor]);
    expect(credit.rows[0]?.label).toBe(`SpamBank: ${w.domain}`);

    const released = await releasePaid(
      pool,
      w.driver,
      () => w.now,
      () => undefined,
    );
    expect(released.released).toBeGreaterThanOrEqual(1);
    expect(folders(w.script.emails[w.id])).toEqual(["inbox"]);
    const after = await pool.query<{ released_at: Date | null }>(
      "SELECT released_at FROM spambank.reach_invoice WHERE mailbox_id = $1",
      [w.box.id],
    );
    expect(after.rows[0]?.released_at).not.toBeNull();
  });

  it("sends a sender the group shut out to Spam, with no invoice and no notice", async () => {
    const w = await setup("junk");
    await pool.query(
      `INSERT INTO spambank.sender_block (region, org_domain, status, blocked_at, threshold_at_block)
       VALUES ('AU', $1, 'blocked', now(), 25)`,
      [w.domain],
    );
    expect(await runAutoreply(w.deps, { mailboxId: w.box.id, emailId: w.id })).toEqual({
      status: "decided",
      decision: "sender_blocked",
    });
    expect(folders(w.script.emails[w.id])).toEqual(["spam"]);
    expect(w.mailer.sent).toHaveLength(0);
    const { rows } = await pool.query(
      "SELECT 1 FROM spambank.reach_invoice WHERE mailbox_id = $1",
      [w.box.id],
    );
    expect(rows).toHaveLength(0);
  });

  it("issues the invoice in dry_run but sends nothing", async () => {
    const w = await setup("junk");
    const deps = { ...w.deps, settings: { ...w.deps.settings, mode: "dry_run" as const } };
    expect(await runAutoreply(deps, { mailboxId: w.box.id, emailId: w.id })).toEqual({
      status: "decided",
      decision: "would_send",
    });
    expect(w.mailer.sent).toHaveLength(0);
    const { rows } = await pool.query(
      "SELECT status FROM spambank.reach_invoice WHERE mailbox_id = $1",
      [w.box.id],
    );
    expect(rows).toEqual([{ status: "open" }]);
  });
});
