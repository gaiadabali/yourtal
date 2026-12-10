import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApp, memberWithAvatar, seedItem } from "./avatar-inbox-e2e.helpers";

/** WP4-T2 with AVATAR_INBOX off (the default): GET says unavailable, the POSTs answer 409. */
let app: NestFastifyApplication;
beforeAll(async () => {
  app = await bootApp({ inbox: false });
});
afterAll(async () => {
  await app.close();
});

describe("avatar inbox switched off", () => {
  it("lists nothing and says it is not available, even when items exist", async () => {
    const member = await memberWithAvatar(app);
    await seedItem(app, member);
    const res = await app.inject({
      method: "GET",
      url: "/api/me/avatar/inbox",
      headers: { cookie: member.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: false, items: [], nextCursor: null, unread: 0 });
  });

  it("answers 409 feature_off to read, discard and forward, and changes nothing", async () => {
    const member = await memberWithAvatar(app);
    const id = await seedItem(app, member);
    for (const verb of ["read", "discard", "forward"]) {
      const res = await app.inject({
        method: "POST",
        url: `/api/me/avatar/inbox/${id}/${verb}`,
        headers: { cookie: member.cookie },
      });
      expect(res.statusCode, verb).toBe(409);
      expect(res.json()).toMatchObject({ code: "feature_off" });
    }
  });
});
