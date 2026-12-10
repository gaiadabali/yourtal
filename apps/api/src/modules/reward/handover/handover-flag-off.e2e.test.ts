import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionFor } from "../../../shared/testing/session-for";
import {
  bootApp,
  business,
  campaignWithLines,
  pairedDevice,
  seedHolding,
} from "./handover-e2e.helpers";

/** WP3 with REWARD_HANDOVERS off (the default): member and counter routes answer 409 feature_off. */
let app: NestFastifyApplication;
beforeAll(async () => {
  app = await bootApp(false);
});
afterAll(async () => {
  await app.close();
});

describe("handovers switched off", () => {
  it("refuses every member and counter route, empties the Studio queue, and adds no handover key", async () => {
    const shop = await business(app);
    const campaignId = await campaignWithLines(app, shop, [
      { lineNo: 1, kind: "freebie", title: "Free coffee", handoverMethods: ["counter", "email"] },
    ]);
    const member = await sessionFor(app, { jurisdiction: "AU" });
    const holdingId = await seedHolding({
      userId: member.userId,
      businessId: shop.businessId,
      kind: "freebie",
      campaignId,
      lineNo: 1,
    });
    const device = await pairedDevice(shop.businessId);

    const calls = [
      app.inject({
        method: "POST",
        url: `/api/wallet/holdings/${holdingId}/pickup`,
        headers: { cookie: member.cookie },
      }),
      app.inject({
        method: "POST",
        url: `/api/wallet/holdings/${holdingId}/claim`,
        headers: { cookie: member.cookie },
        payload: { method: "email" },
      }),
      app.inject({
        method: "POST",
        url: `/api/wallet/holdings/${holdingId}/received`,
        headers: { cookie: member.cookie },
      }),
      app.inject({
        method: "POST",
        url: "/api/counter/pickups/lookup",
        headers: { authorization: `Bearer ${device.secret}` },
        payload: { code: "ABCDEFGH23" },
      }),
      app.inject({
        method: "POST",
        url: "/api/counter/pickups/capture",
        headers: { authorization: `Bearer ${device.secret}`, "idempotency-key": "off-1" },
        payload: { code: "ABCDEFGH23" },
      }),
      app.inject({
        method: "POST",
        url: `/api/${shop.businessId}/studio/handovers/${holdingId}/sent`,
        headers: { cookie: shop.owner.cookie },
      }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toMatchObject({ code: "feature_off" });
    }

    const list = await app.inject({
      method: "GET",
      url: `/api/${shop.businessId}/studio/handovers`,
      headers: { cookie: shop.owner.cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({
      available: false,
      messagesAvailable: false,
      handovers: [],
    });

    const held = await app.inject({
      method: "GET",
      url: "/api/wallet/holdings",
      headers: { cookie: member.cookie },
    });
    expect(held.statusCode).toBe(200);
    expect(held.body).not.toContain('"handover"');
  });
});
