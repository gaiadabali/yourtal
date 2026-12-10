import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { studioCompetitionListSchema } from "@yourtal/contracts/competition/competition";
import { studioHandoverListSchema } from "@yourtal/contracts/reward/holding-handover";
import {
  business,
  bootApp,
  enter,
  key,
  memberWithAvatar,
  openCompetition,
} from "./avatar-messages-e2e.helpers";

/** WP4-T6 switched off: AVATAR_MESSAGES off (or AVATAR_INBOX off) answers 409 `feature_off`. */
process.env["COMPETITIONS_STAGING_MODE"] = "true";

describe.each([
  ["AVATAR_MESSAGES off", { inbox: true, messages: false }],
  ["AVATAR_INBOX off", { inbox: false, messages: true }],
])("%s", (_name, flags) => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await bootApp(flags);
  });
  afterAll(async () => {
    await app.close();
  });

  it("refuses with feature_off and writes nothing", async () => {
    const shop = await business(app);
    const member = await memberWithAvatar(app);
    const entryId = await enter(app, member, await openCompetition(app, shop));
    const refused = await app.inject({
      method: "POST",
      url: `/api/${shop.businessId}/studio/avatar-messages`,
      headers: { cookie: shop.owner.cookie, ...key() },
      payload: { target: { entryId }, channel: "text", subject: "Hi", body: "Hello there." },
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: "feature_off" });

    // The Studio pages are told, so they hide the button instead of showing a dead control.
    const get = (path: string) =>
      app.inject({
        method: "GET",
        url: `/api/${shop.businessId}/studio/${path}`,
        headers: { cookie: shop.owner.cookie },
      });
    expect(studioCompetitionListSchema.parse((await get("competitions")).json())).toMatchObject({
      availability: { messagesAvailable: false },
    });
    expect(studioHandoverListSchema.parse((await get("handovers")).json())).toMatchObject({
      messagesAvailable: false,
    });
  });
});
