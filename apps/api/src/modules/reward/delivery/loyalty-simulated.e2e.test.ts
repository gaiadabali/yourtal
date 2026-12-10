import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { walletHoldingsSchema } from "@yourtal/contracts/reward/wallet-holdings";
import { AppModule } from "../../../app.module";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { BasketDelivery } from "./basket-delivery.service";
import { pointsCampaign, pointsLine } from "./loyalty-e2e.helpers";

/**
 * WP3-T7 over HTTP and Postgres with `LOYALTY_PARTNER_DRIVER=simulated` (this file only): a
 * member finishing a campaign with a business-points line gets a balance on the demo ledger under
 * a member number we issued, the holding says `credited`, the wallet shows the row, a replay adds
 * nothing, and erasing the member removes the account and credits but keeps the scheme.
 */
process.env["LOYALTY_PARTNER_DRIVER"] = "simulated";

let app: NestFastifyApplication;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
const MEMBER_REF = /^YT-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

function deliver(viewer: TestSession, campaignId: string) {
  return app.get(BasketDelivery, { strict: false }).deliver({
    userId: viewer.userId,
    region: "AU",
    campaignId,
    scoringRule: "per_question",
    asked: 5,
    correct: 5,
  });
}

const walletOf = async (viewer: TestSession) => {
  const res = await app.inject({
    method: "GET",
    url: "/api/wallet/holdings",
    headers: { cookie: viewer.cookie },
  });
  expect(res.statusCode).toBe(200);
  return { wallet: walletHoldingsSchema.parse(res.json()), raw: res.body };
};

const holdingOf = async (userId: string) =>
  (
    await db.execute<{
      id: string;
      partner_credit_state: string | null;
      partner_credit_ref: string | null;
    }>(
      sql`SELECT id, partner_credit_state, partner_credit_ref FROM reward.holding
           WHERE user_id = ${userId} AND kind = 'business_points'`,
    )
  ).rows;

const accountsOf = async (userId: string) =>
  (
    await db.execute<{ member_ref: string; balance_points: string; programme_id: string }>(
      sql`SELECT member_ref, balance_points::text AS balance_points, programme_id::text AS programme_id
            FROM reward.loyalty_account WHERE user_id = ${userId}`,
    )
  ).rows;

describe("loyalty points on the simulated partner ledger", () => {
  it("credits the balance, numbers the account, marks the holding, and the wallet shows the row", async () => {
    const { businessId, campaignId } = await pointsCampaign(app, db, [
      pointsLine(1, "Bean Club", 120, "beans"),
    ]);
    const member = await sessionFor(app, { jurisdiction: "AU" });

    const plan = await deliver(member, campaignId);
    expect(plan?.lines.map((l) => l.lineNo)).toEqual([1]);

    const held = await holdingOf(member.userId);
    expect(held).toHaveLength(1);
    expect(held[0]?.partner_credit_state).toBe("credited");
    expect(held[0]?.partner_credit_ref).toMatch(/^sim-ledger:[0-9a-f-]{36}$/);
    const accounts = await accountsOf(member.userId);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.balance_points).toBe("120");
    expect(accounts[0]?.member_ref).toMatch(MEMBER_REF);

    const { wallet, raw } = await walletOf(member);
    expect(wallet.businessPoints).toEqual([
      {
        businessId,
        businessName: expect.any(String) as string,
        programme: "Bean Club",
        points: 120,
        pointsLabel: "beans",
        memberRef: accounts[0]?.member_ref,
        simulated: true,
      },
    ]);
    // OD-8: the wallet carries our member number, never the member's own details or id.
    expect(raw).not.toContain(member.email);
    expect(raw).not.toContain(member.userId);

    // A replay of the same finish adds nothing: one holding, one credit, the same balance.
    await deliver(member, campaignId);
    expect(await holdingOf(member.userId)).toHaveLength(1);
    expect((await accountsOf(member.userId))[0]?.balance_points).toBe("120");
    const credits = await db.execute<{ n: string }>(sql`
      SELECT count(*) AS n FROM reward.loyalty_credit c
        JOIN reward.loyalty_account a ON a.id = c.account_id WHERE a.user_id = ${member.userId}`);
    expect(Number(credits.rows[0]?.n)).toBe(1);
  });

  it("reuses the member number for a second campaign of the same scheme and sums the balance", async () => {
    const first = await pointsCampaign(app, db, [pointsLine(1, "Bean Club", 120, null)]);
    const second = await pointsCampaign(app, db, [pointsLine(1, "Bean Club", 30, "stamps")], first);
    const member = await sessionFor(app, { jurisdiction: "AU" });

    await deliver(member, first.campaignId);
    const ref = (await accountsOf(member.userId))[0]?.member_ref;
    await deliver(member, second.campaignId);

    const accounts = await accountsOf(member.userId);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ member_ref: ref, balance_points: "150" });
    const { wallet } = await walletOf(member);
    // The first line to name the scheme set its label; the second does not rename it.
    expect(wallet.businessPoints).toHaveLength(1);
    expect(wallet.businessPoints[0]).toMatchObject({
      programme: "Bean Club",
      points: 150,
      pointsLabel: "points",
      memberRef: ref,
    });
  });

  it("erases the member's account and credits but keeps the business's scheme (DSAR)", async () => {
    const { businessId, campaignId } = await pointsCampaign(app, db, [
      pointsLine(1, "Bean Club", 40, null),
    ]);
    const member = await sessionFor(app, { jurisdiction: "AU" });
    const other = await sessionFor(app, { jurisdiction: "AU" });
    await deliver(member, campaignId);
    await deliver(other, campaignId);
    expect(await accountsOf(member.userId)).toHaveLength(1);
    const creditRef = (await holdingOf(member.userId))[0]?.partner_credit_ref;
    expect(creditRef).toMatch(/^sim-ledger:/);

    await db.execute(sql`SELECT platform.erase_reward_subject(${member.userId})`);

    expect(await accountsOf(member.userId)).toEqual([]);
    const credits = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM reward.loyalty_credit WHERE partner_ref = ${creditRef}`,
    );
    expect(Number(credits.rows[0]?.n)).toBe(0);
    // Another member's account and the scheme itself stay.
    expect(await accountsOf(other.userId)).toHaveLength(1);
    const programme = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM reward.loyalty_programme WHERE business_id = ${businessId} AND name = 'Bean Club'`,
    );
    expect(Number(programme.rows[0]?.n)).toBe(1);
    expect((await walletOf(member)).wallet.businessPoints).toEqual([]);
  });
});
