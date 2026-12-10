import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  avatarInboxPageSchema,
  staffAvatarInboxSimulatedSchema,
} from "@yourtal/contracts/avatar/avatar-inbox";
import type { StaffRole } from "@yourtal/contracts/staff/session";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { AvatarService } from "../../avatar/avatar.service";
import { bootApp, memberWithAvatar } from "../../avatar/inbox/avatar-inbox-e2e.helpers";
import { grantStaffRole, ownerPool } from "../staff.test-helper";

/**
 * WP4-T4 end to end: support and ops write a demo item into a member's inbox; every other role is
 * refused; the member sees the item as a demo item; staff never see the member's contacts. The
 * switch and provider refusals are in staff-avatar-inbox.controller.test.ts.
 */
let app: NestFastifyApplication;
let owner: Pool;

beforeAll(async () => {
  app = await bootApp({ inbox: true });
  owner = ownerPool();
});
afterAll(async () => {
  await owner.end();
  await app.close();
});

async function staff(target: NestFastifyApplication, role: StaffRole): Promise<TestSession> {
  const session = await sessionFor(target, { jurisdiction: "AU" });
  await grantStaffRole(owner, session.userId, role);
  return session;
}

const simulate = (target: NestFastifyApplication, who: TestSession, payload: object) =>
  target.inject({
    method: "POST",
    url: "/api/staff/avatar-inbox/simulate",
    headers: { cookie: who.cookie },
    payload,
  });

const body = (userId: string, over: object = {}) => ({
  userId,
  channel: "text",
  senderLabel: "Demo Cafe",
  subject: "Your coffee",
  body: "Your free coffee is ready.",
  ...over,
});

describe("POST /api/staff/avatar-inbox/simulate", () => {
  it.each(["support", "ops"] as const)(
    "lets %s write an item the member then sees as a demo item",
    async (role) => {
      const member = await memberWithAvatar(app);
      const who = await staff(app, role);
      const res = await simulate(app, who, body(member.userId, { channel: "post" }));
      expect(res.statusCode, res.body).toBe(200);
      const made = staffAvatarInboxSimulatedSchema.parse(res.json());
      expect(Object.keys(res.json<object>()).sort()).toEqual(["createdAt", "id", "simulated"]);

      const seen = await app.inject({
        method: "GET",
        url: "/api/me/avatar/inbox",
        headers: { cookie: member.cookie },
      });
      const page = avatarInboxPageSchema.parse(seen.json());
      expect(page.unread).toBe(1);
      expect(page.items[0]).toMatchObject({
        id: made.id,
        channel: "post",
        senderLabel: "Demo Cafe",
        subject: "Your coffee",
        body: "Your free coffee is ready.",
        simulated: true,
        source: "staff_tool",
        state: "unread",
      });
    },
  );

  it("never puts the member's number, box, email or address in the answer", async () => {
    const member = await memberWithAvatar(app);
    const stored = await app.get(AvatarService, { strict: false }).find(member.userId);
    const who = await staff(app, "support");
    const res = await simulate(app, who, body(member.userId));
    expect(res.statusCode).toBe(200);
    for (const secret of [stored?.phone, stored?.poBox, member.email, member.userId]) {
      if (secret !== null && secret !== undefined) expect(res.body).not.toContain(secret);
    }
  });

  it.each(["finance", "moderator", "risk_analyst"] as const)(
    "refuses %s with 403",
    async (role) => {
      const member = await memberWithAvatar(app);
      const who = await staff(app, role);
      const res = await simulate(app, who, body(member.userId));
      expect(res.statusCode, res.body).toBe(403);
      const seen = await app.inject({
        method: "GET",
        url: "/api/me/avatar/inbox",
        headers: { cookie: member.cookie },
      });
      expect(avatarInboxPageSchema.parse(seen.json()).items).toEqual([]);
    },
  );

  it("refuses an ordinary member, and a caller who is not signed in", async () => {
    const member = await memberWithAvatar(app);
    const other = await memberWithAvatar(app);
    expect((await simulate(app, other, body(member.userId))).statusCode).toBe(403);
    const anon = await app.inject({
      method: "POST",
      url: "/api/staff/avatar-inbox/simulate",
      payload: body(member.userId),
    });
    expect(anon.statusCode).toBe(401);
  });

  it("answers 404 avatar_not_found for a member with no avatar", async () => {
    const who = await staff(app, "ops");
    const res = await simulate(app, who, body(`no-such-${randomUUID()}`));
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json()).toMatchObject({ code: "avatar_not_found" });
  });

  it("answers 400 for a body that is empty, too long or names an unknown channel", async () => {
    const member = await memberWithAvatar(app);
    const who = await staff(app, "support");
    for (const over of [{ body: "" }, { body: "x".repeat(2001) }, { channel: "fax" }]) {
      expect((await simulate(app, who, body(member.userId, over))).statusCode).toBe(400);
    }
  });

  it("audits the call without the member's contacts in the row", async () => {
    const member = await memberWithAvatar(app);
    const who = await staff(app, "support");
    const res = await simulate(app, who, body(member.userId));
    expect(res.statusCode).toBe(200);
    const rows = await owner.query<{
      action: string;
      outcome: string;
      target_kind: string;
      target_id: string;
      region: string;
      detail: unknown;
    }>(
      `SELECT action, outcome, target_kind, target_id, region, detail FROM staff.audit_event
        WHERE actor_user_id = $1 AND action = 'avatar_inbox.simulate'`,
      [who.userId],
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      outcome: "succeeded",
      target_kind: "avatar",
      target_id: member.userId,
      region: "AU",
    });
    expect(JSON.stringify(rows.rows[0]?.detail)).not.toMatch(/\+61|PO Box|@/);
  });
});
