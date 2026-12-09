import { randomUUID } from "node:crypto";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { walletCashDetailSchema } from "@yourtal/contracts/reward/wallet-cash";
import { walletHoldingsSchema } from "@yourtal/contracts/reward/wallet-holdings";
import { AppModule } from "../../app.module";
import { sessionFor } from "../../shared/testing/session-for";
import { REWARD_CASH_SIM_ENABLED } from "./reward.tokens";

/**
 * WP1-T4 (OD-3) and WP1-T5 over HTTP and Postgres, with the cash simulation on and the WP1
 * switches at their defaults: a top-up is refused and nothing offers one, and the payout
 * account routes are off because cash-out settles on the book rail.
 */
let app: NestFastifyApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(REWARD_CASH_SIM_ENABLED)
    .useValue(true)
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

describe("top-up, switched off by default", () => {
  it("refuses a top-up and says so in the cash and holdings reads", async () => {
    const member = await sessionFor(app, { jurisdiction: "AU" });
    const topUp = await app.inject({
      method: "POST",
      url: "/api/wallet/cash/requests",
      headers: { cookie: member.cookie, "idempotency-key": `test-${randomUUID()}` },
      payload: { direction: "top_up", amountMinor: 1_000 },
    });
    expect(topUp.statusCode).toBe(409);
    expect(topUp.json()).toMatchObject({ code: "top_up_disabled" });

    const cash = walletCashDetailSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: "/api/wallet/cash",
          headers: { cookie: member.cookie },
        })
      ).json(),
    );
    expect(cash).toMatchObject({ topUpEnabled: false, availableMinor: 0, requests: [] });

    const holdings = walletHoldingsSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: "/api/wallet/holdings",
          headers: { cookie: member.cookie },
        })
      ).json(),
    );
    expect(holdings.cash?.topUpEnabled).toBe(false);
  });
});

describe("payout account on the book rail (the default)", () => {
  it("answers feature_off on both routes", async () => {
    const member = await sessionFor(app, { jurisdiction: "AU" });
    for (const [method, url] of [
      ["GET", "/api/wallet/cash/payout-account"],
      ["POST", "/api/wallet/cash/payout-account/link"],
    ] as const) {
      const response = await app.inject({ method, url, headers: { cookie: member.cookie } });
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: "feature_off" });
    }
  });
});
