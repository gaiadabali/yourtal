import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { walletHoldingsSchema } from "@yourtal/contracts/reward/wallet-holdings";
import { AppModule } from "../../../app.module";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import { sessionFor } from "../../../shared/testing/session-for";
import { BasketDelivery } from "./basket-delivery.service";
import { pointsCampaign, pointsLine } from "./loyalty-e2e.helpers";

/**
 * WP3-T7 with the switch left alone (`record_only`, the default): delivery behaves as it did
 * before loyalty accounts. The holding is `credited` with a `record-only:` reference, and no
 * programme, account or credit is made, so the wallet row has no member number or demo marker.
 */
delete process.env["LOYALTY_PARTNER_DRIVER"];

let app: NestFastifyApplication;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);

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

describe("loyalty points under record_only (the default)", () => {
  it("records a reference, keeps no account, and the wallet row is the plain one", async () => {
    const { businessId, campaignId } = await pointsCampaign(app, db, [
      pointsLine(1, "Bean Club", 120, "beans"),
    ]);
    const member = await sessionFor(app, { jurisdiction: "AU" });

    await app.get(BasketDelivery, { strict: false }).deliver({
      userId: member.userId,
      region: "AU",
      campaignId,
      scoringRule: "per_question",
      asked: 5,
      correct: 5,
    });

    const held = await db.execute<{ partner_credit_state: string; partner_credit_ref: string }>(
      sql`SELECT partner_credit_state, partner_credit_ref FROM reward.holding
           WHERE user_id = ${member.userId} AND kind = 'business_points'`,
    );
    expect(held.rows).toHaveLength(1);
    expect(held.rows[0]?.partner_credit_state).toBe("credited");
    expect(held.rows[0]?.partner_credit_ref).toMatch(/^record-only:[0-9a-f]{24}$/);

    const made = await db.execute<{ accounts: string; programmes: string }>(sql`
      SELECT (SELECT count(*) FROM reward.loyalty_account WHERE user_id = ${member.userId}) AS accounts,
             (SELECT count(*) FROM reward.loyalty_programme WHERE business_id = ${businessId}) AS programmes`);
    expect(made.rows[0]).toEqual({ accounts: "0", programmes: "0" });

    const res = await app.inject({
      method: "GET",
      url: "/api/wallet/holdings",
      headers: { cookie: member.cookie },
    });
    const wallet = walletHoldingsSchema.parse(res.json());
    expect(wallet.businessPoints).toHaveLength(1);
    expect(wallet.businessPoints[0]).toMatchObject({ programme: "Bean Club", points: 120 });
    expect(wallet.businessPoints[0]).not.toHaveProperty("memberRef");
    expect(wallet.businessPoints[0]).not.toHaveProperty("simulated");
    expect(wallet.businessPoints[0]).not.toHaveProperty("pointsLabel");
  });
});
