import { randomUUID } from "node:crypto";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  publicWalletTermsSchema,
  walletTermsAcceptanceSchema,
} from "@yourtal/contracts/reward/wallet-terms";
import { AppModule } from "../../../app.module";
import { sessionFor } from "../../../shared/testing/session-for";
import { REWARD_CASH_SETTINGS, REWARD_CASH_SIM_ENABLED } from "../reward.tokens";
import { WALLET_TERMS_SETTINGS } from "./wallet-terms.tokens";

/**
 * WP1-T9 (OD-5) over HTTP and Postgres. The settings object is shared with the app and changed
 * between steps: the service reads it on every call, like a restart with a new env would.
 * The gates run before anything else a money route checks, so "not gated" shows as the route's
 * own next refusal (no cash, no such outlet, not your item), with no seeding.
 */
const settings: { published: boolean; version: string | null } = {
  published: false,
  version: null,
};
let app: NestFastifyApplication;
const key = () => ({ "idempotency-key": `test-${randomUUID()}` });

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(REWARD_CASH_SIM_ENABLED)
    .useValue(true)
    .overrideProvider(REWARD_CASH_SETTINGS)
    .useValue({ topUpEnabled: true })
    .overrideProvider(WALLET_TERMS_SETTINGS)
    .useValue(settings)
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

async function termsOf(cookie: string) {
  const res = await app.inject({ method: "GET", url: "/api/wallet/terms", headers: { cookie } });
  expect(res.statusCode).toBe(200);
  return walletTermsAcceptanceSchema.parse(res.json());
}

const cashOut = (cookie: string) =>
  app.inject({
    method: "POST",
    url: "/api/wallet/cash/requests",
    headers: { cookie, ...key() },
    payload: { direction: "cash_out", amountMinor: 1_000 },
  });
const topUp = (cookie: string) =>
  app.inject({
    method: "POST",
    url: "/api/wallet/cash/requests",
    headers: { cookie, ...key() },
    payload: { direction: "top_up", amountMinor: 700 },
  });
const spend = (cookie: string) =>
  app.inject({
    method: "POST",
    url: `/api/wallet/outlets/${randomUUID()}/spends`,
    headers: { cookie, ...key() },
    payload: { amountMinor: 500 },
  });
const accept = (cookie: string, feature: string, version: string) =>
  app.inject({
    method: "POST",
    url: `/api/wallet/terms/${feature}/accept`,
    headers: { cookie, ...key() },
    payload: { version },
  });

describe("wallet terms, unpublished (the default)", () => {
  it("reports published:false, offers nothing to accept, and gates nothing", async () => {
    const member = await sessionFor(app, { jurisdiction: "AU" });
    const pub = await app.inject({ method: "GET", url: "/api/public/wallet-terms" });
    expect(pub.statusCode).toBe(200);
    expect(publicWalletTermsSchema.parse(pub.json())).toEqual({ published: false, version: null });

    expect(await termsOf(member.cookie)).toEqual({
      published: false,
      version: null,
      features: [
        { feature: "cash_out", accepted: false },
        { feature: "outlets", accepted: false },
        { feature: "trading", accepted: false },
      ],
    });
    expect((await accept(member.cookie, "cash_out", "v1")).json()).toMatchObject({
      code: "terms_not_published",
    });
    expect((await cashOut(member.cookie)).json()).toMatchObject({ code: "insufficient_cash" });
    expect((await spend(member.cookie)).json()).toMatchObject({ code: "outlet_not_found" });
  });

  it("needs a signed-in member for the member routes, and none for the public one", async () => {
    expect((await app.inject({ method: "GET", url: "/api/wallet/terms" })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/wallet/terms/cash_out/accept",
          headers: key(),
          payload: { version: "v1" },
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe("wallet terms, published", () => {
  it("gates cash-out, outlet spends and priced trades until each is accepted, and a version bump asks again", async () => {
    Object.assign(settings, { published: true, version: "v1" });
    try {
      const a = await sessionFor(app, { jurisdiction: "AU" });
      const b = await sessionFor(app, { jurisdiction: "AU" });
      const avatarB = await app.inject({
        method: "GET",
        url: "/api/avatar/me",
        headers: { cookie: b.cookie },
      });
      const bName = avatarB.json<{ name: string }>().name;
      await app.inject({ method: "GET", url: "/api/avatar/me", headers: { cookie: a.cookie } });
      const offer = (priceMinor: number | null) =>
        app.inject({
          method: "POST",
          url: "/api/wallet/trades",
          headers: { cookie: a.cookie, ...key() },
          payload: {
            itemKind: "prize",
            itemId: randomUUID(),
            recipientAvatarName: bName,
            priceMinor,
          },
        });

      expect(await app.inject({ method: "GET", url: "/api/public/wallet-terms" })).toMatchObject({
        statusCode: 200,
      });
      expect((await termsOf(a.cookie)).version).toBe("v1");

      // Nothing accepted: all three gated with the same code, as a 409.
      for (const res of [await cashOut(a.cookie), await spend(a.cookie), await offer(200)]) {
        expect(res.statusCode).toBe(409);
        expect(res.json()).toMatchObject({ code: "terms_not_accepted" });
      }
      // Not gated: giving something away, and a top-up (it is not a cash-out).
      expect((await offer(null)).json()).toMatchObject({ code: "item_not_tradeable" });
      expect((await topUp(a.cookie)).json()).toMatchObject({ state: "pending" });

      // The wrong version, and a feature that does not exist.
      expect((await accept(a.cookie, "cash_out", "v0")).json()).toMatchObject({
        code: "terms_version_mismatch",
      });
      expect((await accept(a.cookie, "banking", "v1")).statusCode).toBe(404);

      // Accept per feature: only that feature opens, and accepting twice changes nothing.
      const first = await accept(a.cookie, "cash_out", "v1");
      expect(first.statusCode).toBe(200);
      await accept(a.cookie, "cash_out", "v1");
      expect(walletTermsAcceptanceSchema.parse(first.json()).features).toEqual([
        { feature: "cash_out", accepted: true },
        { feature: "outlets", accepted: false },
        { feature: "trading", accepted: false },
      ]);
      expect((await cashOut(a.cookie)).json()).toMatchObject({ code: "insufficient_cash" });
      expect((await spend(a.cookie)).json()).toMatchObject({ code: "terms_not_accepted" });
      expect((await offer(200)).json()).toMatchObject({ code: "terms_not_accepted" });

      await accept(a.cookie, "outlets", "v1");
      await accept(a.cookie, "trading", "v1");
      expect((await spend(a.cookie)).json()).toMatchObject({ code: "outlet_not_found" });
      expect((await offer(200)).json()).toMatchObject({ code: "item_not_tradeable" });
      // Another member is not covered by A's acceptance.
      expect((await cashOut(b.cookie)).json()).toMatchObject({ code: "terms_not_accepted" });

      // A new version asks everyone again.
      Object.assign(settings, { version: "v2" });
      expect((await termsOf(a.cookie)).features.every((f) => !f.accepted)).toBe(true);
      expect((await cashOut(a.cookie)).json()).toMatchObject({ code: "terms_not_accepted" });
      expect((await accept(a.cookie, "cash_out", "v1")).json()).toMatchObject({
        code: "terms_version_mismatch",
      });
      await accept(a.cookie, "cash_out", "v2");
      expect((await cashOut(a.cookie)).json()).toMatchObject({ code: "insufficient_cash" });
    } finally {
      Object.assign(settings, { published: false, version: null });
    }
  });
});
