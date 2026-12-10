import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { hash as argon2Hash } from "@node-rs/argon2";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { Pool } from "pg";
import { expect } from "vitest";
import { AppModule } from "../../../app.module";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import { seedBusinessMembership } from "../../../shared/testing/seed-business-membership";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { merchantLocations } from "../../store/persistence/schema/listing.table";
import { issueDeviceCredential, issuePairingCode } from "../../devices/crypto/device-token";
import { DrizzleCounterDeviceRepository } from "../../devices/persistence/drizzle-counter-device.repository";
import { REWARD_HANDOVERS } from "../reward.tokens";

/** Shared setup for the WP3 handover e2e files: a booted app, businesses, devices and holdings. */
export const db = createAppDb(
  process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "",
);
const devices = new DrizzleCounterDeviceRepository(db);
export const HOUR = 60 * 60 * 1000;
export const key = () => ({ "idempotency-key": `test-${randomUUID()}` });

export async function bootApp(handovers: boolean): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(REWARD_HANDOVERS)
    .useValue(handovers)
    .compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

export interface Business {
  readonly owner: TestSession;
  readonly businessId: string;
}

export async function business(app: NestFastifyApplication): Promise<Business> {
  const owner = await sessionFor(app, { jurisdiction: "AU" });
  const businessId = await seedBusinessMembership(db, { userId: owner.userId, role: "owner" });
  return { owner, businessId };
}

type LineKind = "freebie" | "instant_gift" | "prize";
export interface LineSpec {
  readonly lineNo: number;
  readonly kind: LineKind;
  readonly title: string;
  readonly handoverMethods: readonly string[];
}

/** A draft campaign with a basket of non-cash lines, made through the real Studio routes. */
export async function campaignWithLines(
  app: NestFastifyApplication,
  ctx: Business,
  lines: readonly LineSpec[],
): Promise<string> {
  const now = Date.now();
  const created = await app.inject({
    method: "POST",
    url: `/api/${ctx.businessId}/studio/campaigns`,
    headers: { cookie: ctx.owner.cookie, ...key() },
    payload: {
      kind: "long_form",
      format: "video",
      title: "Handover campaign",
      synopsis: "A campaign with a basket of things to use.",
      durationSeconds: 20 * 60,
      contentCategory: "food-and-drink",
      audience: "all_ages",
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + 30 * 24 * HOUR).toISOString(),
    },
  });
  expect(created.statusCode).toBe(201);
  const campaignId = created.json<{ id: string }>().id;
  const put = await app.inject({
    method: "PUT",
    url: `/api/${ctx.businessId}/studio/campaigns/${campaignId}/basket`,
    headers: { cookie: ctx.owner.cookie },
    payload: {
      cash: null,
      lines: lines.map((line) => ({
        unitsPerViewer: 1,
        thresholdCorrect: null,
        maxUnits: null,
        listingId: null,
        competitionId: null,
        validDays: 30,
        ...line,
      })),
    },
  });
  expect(put.statusCode, put.body).toBe(200);
  return campaignId;
}

export interface HoldingSpec {
  readonly userId: string;
  readonly businessId: string;
  readonly kind: LineKind;
  readonly title?: string;
  readonly campaignId?: string;
  readonly lineNo?: number;
  readonly externalRef?: string;
  readonly expiresAt?: Date | null;
  readonly claimStep?: "to_claim" | null;
}

export async function seedHolding(spec: HoldingSpec): Promise<string> {
  const id = randomUUID();
  const expiresAt =
    spec.expiresAt === undefined ? new Date(Date.now() + 30 * 24 * HOUR) : spec.expiresAt;
  // A date already past is allowed, as long as the item was earned before it.
  const earnedAt = new Date(Math.min(Date.now(), expiresAt?.getTime() ?? Date.now()) - 2 * HOUR);
  await db.execute(sql`
    INSERT INTO reward.holding (id, user_id, region, kind, campaign_id, line_no, business_id, title,
                                quantity, earned_at, expires_at, external_ref, claim_step)
    VALUES (${id}, ${spec.userId}, 'AU', ${spec.kind}, ${spec.campaignId ?? null}, ${spec.lineNo ?? null},
            ${spec.businessId}, ${spec.title ?? "Free coffee"}, 1,
            ${earnedAt}, ${expiresAt},
            ${spec.externalRef ?? `test:${id}`}, ${spec.claimStep ?? null})`);
  return id;
}

/** A paired counter device of `businessId`: its bearer secret. */
export async function pairedDevice(businessId: string): Promise<{ secret: string; id: string }> {
  const locationId = randomUUID();
  await db.insert(merchantLocations).values({
    id: locationId,
    merchantId: businessId,
    name: "Handover test store",
    address: "1 Test St",
    district: "Sydney",
  });
  const pairing = issuePairingCode();
  const device = await devices.create({
    businessId,
    region: "AU",
    locationId,
    label: "Front counter",
    pinHash: await argon2Hash("1234"),
    pairingCodeHash: pairing.hash,
    pairingExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
    createdBy: "test-owner",
  });
  const credential = issueDeviceCredential();
  const paired = await devices.pair(device.id, credential.hash, new Date());
  if (paired === null) throw new Error("pairing failed in test setup");
  return { secret: credential.secret, id: device.id };
}

export async function revokeDevice(deviceId: string, businessId: string): Promise<void> {
  const revoked = await devices.revoke(deviceId, businessId, "test-owner");
  if (revoked === null) throw new Error("revoke failed in test setup");
}

/** An active Spambank address for the member: the avatar's email. */
export async function giveMailbox(userId: string): Promise<string> {
  const local = `hand${randomUUID()
    .replaceAll(/[^a-f]/g, "")
    .slice(0, 8)
    .padEnd(8, "a")}`;
  const owner = new Pool({ connectionString: process.env["DATABASE_OWNER_URL"] });
  try {
    await owner.query(
      `INSERT INTO spambank.mailbox (user_id, region, local_part, domain, status, enabled_via)
       VALUES ($1, 'AU', $2, 'spambank.example.test', 'active', 'yourtal')`,
      [userId, local],
    );
  } finally {
    await owner.end();
  }
  return `${local}@spambank.example.test`;
}
