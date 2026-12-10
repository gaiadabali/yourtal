import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { Pool } from "pg";
import { expect } from "vitest";
import { studioCompetitionSchema } from "@yourtal/contracts/competition/competition";
import { AppModule } from "../../../app.module";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { REWARD_HANDOVERS } from "../../reward/reward.tokens";
import {
  HOUR,
  business,
  campaignWithLines,
  db,
  giveMailbox,
  key,
  seedHolding,
  type Business,
} from "../../reward/handover/handover-e2e.helpers";
import { AVATAR_CONTACT_PROVIDER } from "../contacts/avatar-contact-provider";
import type { AvatarContactProvider } from "../contacts/avatar-contact-provider";
import { AVATAR_INBOX_ENABLED } from "../inbox/avatar-inbox.tokens";
import { memberWithAvatar } from "../inbox/avatar-inbox-e2e.helpers";
import { AVATAR_MESSAGES_ENABLED } from "./avatar-messages.tokens";

export { business, db, giveMailbox, key, memberWithAvatar };
export type { Business };

/** Shared setup for the WP4-T5/T6/T7 e2e files: a booted app with the flags chosen per file. */
export async function bootApp(options: {
  readonly inbox: boolean;
  readonly messages: boolean;
  readonly handovers?: boolean;
  readonly provider?: AvatarContactProvider;
}): Promise<NestFastifyApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AVATAR_INBOX_ENABLED)
    .useValue(options.inbox)
    .overrideProvider(AVATAR_MESSAGES_ENABLED)
    .useValue(options.messages)
    .overrideProvider(REWARD_HANDOVERS)
    .useValue(options.handovers ?? true);
  if (options.provider !== undefined) {
    builder = builder.overrideProvider(AVATAR_CONTACT_PROVIDER).useValue(options.provider);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

/** An open competition of `shop` (staging simulation), made through the real Studio route. */
export async function openCompetition(
  app: NestFastifyApplication,
  shop: Business,
): Promise<string> {
  const created = await app.inject({
    method: "POST",
    url: `/api/${shop.businessId}/studio/competitions`,
    headers: { cookie: shop.owner.cookie, ...key() },
    payload: {
      title: "Win a weekend away",
      prizeTitle: "Two nights for two",
      terms: "One entry per member. Adults only. Drawn at random after it closes.",
      opensAt: new Date(Date.now() - HOUR).toISOString(),
      closesAt: new Date(Date.now() + 24 * HOUR).toISOString(),
      jurisdiction: "NSW",
      prizeHandoverMethods: ["counter", "post", "email"],
    },
  });
  expect(created.statusCode, created.body).toBe(201);
  return studioCompetitionSchema.parse(created.json()).competitionId;
}

/** The member enters the competition; the entry id is read back for use as a message target. */
export async function enter(
  app: NestFastifyApplication,
  member: TestSession,
  competitionId: string,
): Promise<string> {
  const entered = await app.inject({
    method: "POST",
    url: `/api/competitions/${competitionId}/entries`,
    headers: { cookie: member.cookie, ...key() },
  });
  expect(entered.statusCode, entered.body).toBe(201);
  const found = await db.execute<{ id: string }>(
    sql`SELECT id FROM competition.entry WHERE competition_id = ${competitionId} AND user_id = ${member.userId}`,
  );
  const id = found.rows[0]?.id;
  if (id === undefined) throw new Error("the entry was not written");
  return id;
}

/** Closes the competition and runs the business's draw; the winner's prize holding id comes back. */
export async function drawAndFindPrize(
  app: NestFastifyApplication,
  shop: Business,
  competitionId: string,
): Promise<string> {
  await db.execute(
    sql`UPDATE competition.competition SET closes_at = now() - interval '1 second' WHERE id = ${competitionId}`,
  );
  const drawn = await app.inject({
    method: "POST",
    url: `/api/${shop.businessId}/studio/competitions/${competitionId}/draw`,
    headers: { cookie: shop.owner.cookie, ...key() },
  });
  expect(drawn.statusCode, drawn.body).toBe(200);
  const prize = await db.execute<{ id: string }>(
    sql`SELECT id FROM reward.holding WHERE external_ref = ${`competition-prize:${competitionId}`}`,
  );
  const id = prize.rows[0]?.id;
  if (id === undefined) throw new Error("no prize was issued");
  return id;
}

/** A requested claim by `method` on a freebie of `shop`; the holding id is the claim's id. */
export async function claimedHolding(
  app: NestFastifyApplication,
  shop: Business,
  member: TestSession,
  method: "post" | "email",
): Promise<string> {
  const campaignId = await campaignWithLines(app, shop, [
    { lineNo: 1, kind: "freebie", title: "Free coffee", handoverMethods: ["counter", method] },
  ]);
  const holdingId = await seedHolding({
    userId: member.userId,
    businessId: shop.businessId,
    kind: "freebie",
    campaignId,
    lineNo: 1,
  });
  const claim = await app.inject({
    method: "POST",
    url: `/api/wallet/holdings/${holdingId}/claim`,
    headers: { cookie: member.cookie },
    payload: { method },
  });
  expect(claim.statusCode, claim.body).toBe(201);
  return holdingId;
}

/**
 * What the simulated email boundary recorded for an address (`platform.sim_outbox`), notices and
 * business messages only: a member's real address also gets its own sign-up mails.
 */
export async function outboxFor(
  recipient: string,
): Promise<{ category: string; subject: string; body: string }[]> {
  const found = await db.execute<{ category: string; subject: string; body: string }>(
    sql`SELECT category, subject, body FROM platform.sim_outbox
         WHERE boundary = 'email' AND recipient = ${recipient}
           AND category IN ('avatar_notice', 'avatar_message') ORDER BY created_at`,
  );
  return found.rows;
}

/** The avatar's mailbox goes off (suspended): nothing may be mailed to it. */
export async function suspendMailbox(userId: string): Promise<void> {
  const owner = new Pool({ connectionString: process.env["DATABASE_OWNER_URL"] });
  try {
    await owner.query(`UPDATE spambank.mailbox SET status = 'suspended' WHERE user_id = $1`, [
      userId,
    ]);
  } finally {
    await owner.end();
  }
}

export const unknownId = (): string => randomUUID();
export { sessionFor };
