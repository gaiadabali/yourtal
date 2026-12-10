import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import {
  newMemberRef,
  RecordOnlyLoyaltyCredit,
  SimulatedPartnerLedger,
  type LoyaltyCreditRequest,
  type LoyaltyPartnerCredit,
} from "./loyalty-partner-credit";

/**
 * WP3-T7 against real Postgres: the demo partner ledger credits each holding once, keeps one
 * account per (avatar, scheme) under our own member number, and a retry or a race never adds
 * points twice. `RecordOnlyLoyaltyCredit` (the default) is unchanged.
 */
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
const ledger = new SimulatedPartnerLedger(db);
const MEMBER_REF = /^YT-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;

async function newHolding(userId: string, businessId: string, title: string): Promise<string> {
  const row = await db.execute<{ id: string }>(sql`
    INSERT INTO reward.holding (user_id, region, kind, business_id, title, quantity, external_ref)
    VALUES (${userId}, 'AU', 'business_points', ${businessId}, ${title}, 1, ${`loyalty-test-${randomUUID()}`})
    RETURNING id`);
  return row.rows[0]!.id;
}

const request = (
  businessId: string,
  programme: string,
  points: number,
  extra: Partial<LoyaltyCreditRequest> = {},
): LoyaltyCreditRequest => ({
  businessId,
  programme,
  memberRef: "holding:ignored",
  points,
  region: "AU",
  ...extra,
});

const accountsOf = async (userId: string) =>
  (
    await db.execute<{
      member_ref: string;
      balance_points: string;
      name: string;
      points_label: string;
    }>(sql`
      SELECT a.member_ref, a.balance_points::text AS balance_points, p.name, p.points_label
        FROM reward.loyalty_account a JOIN reward.loyalty_programme p ON p.id = a.programme_id
       WHERE a.user_id = ${userId} ORDER BY p.name`)
  ).rows;

const creditsOf = async (holdingId: string) =>
  (
    await db.execute<{ partner_ref: string; points: string; state: string }>(sql`
      SELECT partner_ref, points::text AS points, state FROM reward.loyalty_credit WHERE holding_id = ${holdingId}`)
  ).rows;

describe("SimulatedPartnerLedger", () => {
  it("credits a holding once: an account under our own member number, a balance, a reference", async () => {
    const userId = randomUUID();
    const businessId = `biz-${randomUUID()}`;
    const holdingId = await newHolding(userId, businessId, "Bean Club");

    const outcome = await ledger.credit(request(businessId, "Bean Club", 120), {
      holdingId,
      userId,
    });

    expect(outcome.ok).toBe(true);
    const credits = await creditsOf(holdingId);
    expect(credits).toHaveLength(1);
    expect(credits[0]).toMatchObject({ points: "120", state: "credited" });
    expect(outcome).toEqual({ ok: true, ref: credits[0]!.partner_ref });
    expect(credits[0]!.partner_ref).toMatch(/^sim-ledger:[0-9a-f-]{36}$/);
    const accounts = await accountsOf(userId);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      balance_points: "120",
      name: "Bean Club",
      // No label on the line: the scheme says "points".
      points_label: "points",
    });
    expect(accounts[0]!.member_ref).toMatch(MEMBER_REF);
  });

  it("takes the scheme's label from the line", async () => {
    const userId = randomUUID();
    const businessId = `biz-${randomUUID()}`;
    const holdingId = await newHolding(userId, businessId, "Bean Club");
    await ledger.credit(request(businessId, "Bean Club", 10, { pointsLabel: "beans" }), {
      holdingId,
      userId,
    });
    expect((await accountsOf(userId))[0]?.points_label).toBe("beans");
  });

  it("is safe to retry: the same reference, the balance moves once", async () => {
    const userId = randomUUID();
    const businessId = `biz-${randomUUID()}`;
    const holdingId = await newHolding(userId, businessId, "Bean Club");
    const holder = { holdingId, userId };

    const first = await ledger.credit(request(businessId, "Bean Club", 120), holder);
    const again = await ledger.credit(request(businessId, "Bean Club", 120), holder);
    const third = await ledger.credit(request(businessId, "Bean Club", 999), holder);

    expect(again).toEqual(first);
    expect(third).toEqual(first);
    expect(await creditsOf(holdingId)).toHaveLength(1);
    const accounts = await accountsOf(userId);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.balance_points).toBe("120");
  });

  it("is safe under racing calls: one credit, one account, the same reference for all", async () => {
    const userId = randomUUID();
    const businessId = `biz-${randomUUID()}`;
    const holdingId = await newHolding(userId, businessId, "Bean Club");

    const outcomes = await Promise.all(
      Array.from({ length: 8 }, () =>
        ledger.credit(request(businessId, "Bean Club", 120), { holdingId, userId }),
      ),
    );

    const refs = new Set(outcomes.map((o) => (o.ok ? o.ref : o.reason)));
    expect(outcomes.every((o) => o.ok)).toBe(true);
    expect(refs.size).toBe(1);
    expect(await creditsOf(holdingId)).toHaveLength(1);
    const accounts = await accountsOf(userId);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.balance_points).toBe("120");
  });

  it("keeps one account and one member number per scheme, adding to the balance", async () => {
    const userId = randomUUID();
    const businessId = `biz-${randomUUID()}`;
    const one = await newHolding(userId, businessId, "Bean Club");
    const two = await newHolding(userId, businessId, "Bean Club");

    await ledger.credit(request(businessId, "Bean Club", 50), { holdingId: one, userId });
    const before = (await accountsOf(userId))[0]!.member_ref;
    await ledger.credit(request(businessId, "Bean Club", 70), { holdingId: two, userId });

    const accounts = await accountsOf(userId);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ balance_points: "120", member_ref: before });
    expect(await creditsOf(one)).toHaveLength(1);
    expect(await creditsOf(two)).toHaveLength(1);
  });

  it("gives two schemes of one business separate accounts and numbers", async () => {
    const userId = randomUUID();
    const businessId = `biz-${randomUUID()}`;
    const coffee = await newHolding(userId, businessId, "Bean Club");
    const lunch = await newHolding(userId, businessId, "Lunch Club");

    await ledger.credit(request(businessId, "Bean Club", 30), { holdingId: coffee, userId });
    await ledger.credit(request(businessId, "Lunch Club", 5, { pointsLabel: "stamps" }), {
      holdingId: lunch,
      userId,
    });

    const accounts = await accountsOf(userId);
    expect(accounts.map((a) => [a.name, a.balance_points, a.points_label])).toEqual([
      ["Bean Club", "30", "points"],
      ["Lunch Club", "5", "stamps"],
    ]);
    expect(new Set(accounts.map((a) => a.member_ref)).size).toBe(2);
    const programmes = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM reward.loyalty_programme WHERE business_id = ${businessId}`,
    );
    expect(Number(programmes.rows[0]?.n)).toBe(2);
  });

  it("gives two avatars of one scheme their own accounts under one programme", async () => {
    const businessId = `biz-${randomUUID()}`;
    const a = randomUUID();
    const b = randomUUID();
    await ledger.credit(request(businessId, "Bean Club", 10), {
      holdingId: await newHolding(a, businessId, "Bean Club"),
      userId: a,
    });
    await ledger.credit(request(businessId, "Bean Club", 20), {
      holdingId: await newHolding(b, businessId, "Bean Club"),
      userId: b,
    });
    const [accountA, accountB] = [(await accountsOf(a))[0]!, (await accountsOf(b))[0]!];
    expect(accountA.member_ref).not.toBe(accountB.member_ref);
    expect([accountA.balance_points, accountB.balance_points]).toEqual(["10", "20"]);
    const programmes = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM reward.loyalty_programme WHERE business_id = ${businessId}`,
    );
    expect(Number(programmes.rows[0]?.n)).toBe(1);
  });

  it("refuses a credit that does not say whose holding it is", async () => {
    const outcome = await ledger.credit(request(`biz-${randomUUID()}`, "Bean Club", 5));
    expect(outcome).toEqual({ ok: false, reason: "holder_required" });
  });

  it("shows a partner nothing but the scheme, our member number and the points", async () => {
    // The request is the partner's view. Adding a name, email, phone or user id to it must fail
    // this list's type check first (every key has to be named), then this assertion.
    const partnerFields: Record<keyof LoyaltyCreditRequest, true> = {
      businessId: true,
      programme: true,
      memberRef: true,
      points: true,
      region: true,
      pointsLabel: true,
    };
    expect(Object.keys(partnerFields).filter((k) => /user|email|phone|name$/i.test(k))).toEqual([]);

    const userId = randomUUID();
    const businessId = `biz-${randomUUID()}`;
    const holdingId = await newHolding(userId, businessId, "Bean Club");
    const outcome = await ledger.credit(request(businessId, "Bean Club", 5), {
      holdingId,
      userId,
    });
    const account = (await accountsOf(userId))[0]!;
    // What leaves our side: the reference and the member number carry nothing about the member.
    const seenByPartner = JSON.stringify([outcome, account.member_ref, businessId]);
    expect(seenByPartner).not.toContain(userId);
    expect(seenByPartner).not.toContain(holdingId);
    // The scheme and credit tables hold no member column at all.
    const columns = await db.execute<{ table_name: string; column_name: string }>(sql`
      SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'reward' AND table_name IN ('loyalty_programme', 'loyalty_credit')`);
    expect(columns.rows.filter((c) => /user|email|phone|^name$/.test(c.column_name))).toEqual([
      // The programme's own name is the scheme's, not a person's.
      { table_name: "loyalty_programme", column_name: "name" },
    ]);
  });
});

describe("newMemberRef", () => {
  it("is YT- and ten characters with no I, O, 0 or 1, and differs each time", () => {
    const refs = Array.from({ length: 200 }, () => newMemberRef());
    for (const ref of refs) expect(ref).toMatch(MEMBER_REF);
    expect(new Set(refs).size).toBe(200);
  });
});

describe("RecordOnlyLoyaltyCredit", () => {
  it("still records a deterministic reference and keeps no balance", async () => {
    // Typed as the port, which is how delivery calls it (with the holder).
    const driver: LoyaltyPartnerCredit = new RecordOnlyLoyaltyCredit();
    const req = request("biz-1", "Bean Club", 120, { memberRef: "holding:abc" });
    const first = await driver.credit(req);
    expect(first).toEqual(await driver.credit(req));
    expect(first.ok && first.ref).toMatch(/^record-only:[0-9a-f]{24}$/);
    expect(await driver.credit({ ...req, points: 121 })).not.toEqual(first);
    // The holder is not needed and changes nothing.
    expect(await driver.credit(req, { holdingId: randomUUID(), userId: randomUUID() })).toEqual(
      first,
    );
  });
});
