import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { expect } from "vitest";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { seedBusinessMembership } from "../../../shared/testing/seed-business-membership";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";

/** Shared by the two WP3-T7 e2e files: a draft campaign with a given basket, over real HTTP. */
const key = () => ({ "idempotency-key": `test-${randomUUID()}` });

export interface Owner {
  readonly owner: TestSession;
  readonly businessId: string;
}

/** A draft campaign with this basket; pass an earlier result's owner to stay in one business. */
export async function pointsCampaign(
  app: NestFastifyApplication,
  db: AppDb,
  lines: readonly object[],
  existing?: Owner,
) {
  const owner = existing?.owner ?? (await sessionFor(app, { jurisdiction: "AU" }));
  const businessId =
    existing?.businessId ??
    (await seedBusinessMembership(db, { userId: owner.userId, role: "owner" }));
  const now = Date.now();
  const created = await app.inject({
    method: "POST",
    url: `/api/${businessId}/studio/campaigns`,
    headers: { cookie: owner.cookie, ...key() },
    payload: {
      kind: "long_form",
      format: "video",
      title: "Points campaign",
      synopsis: "A campaign that adds loyalty points.",
      durationSeconds: 20 * 60,
      contentCategory: "food-and-drink",
      audience: "all_ages",
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
    },
  });
  expect(created.statusCode).toBe(201);
  const campaignId = created.json<{ id: string }>().id;
  const put = await app.inject({
    method: "PUT",
    url: `/api/${businessId}/studio/campaigns/${campaignId}/basket`,
    headers: { cookie: owner.cookie },
    payload: { cash: null, lines },
  });
  expect(put.statusCode, put.body).toBe(200);
  return { owner, businessId, campaignId };
}

export const pointsLine = (
  lineNo: number,
  title: string,
  units: number,
  pointsLabel: string | null,
) => ({
  lineNo,
  kind: "business_points",
  title,
  unitsPerViewer: units,
  thresholdCorrect: null,
  maxUnits: null,
  listingId: null,
  validDays: null,
  pointsLabel,
});
