import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { expect } from "vitest";
import type { AvatarInboxChannel } from "@yourtal/contracts/avatar/avatar-inbox";
import { AppModule } from "../../../app.module";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { AvatarService } from "../avatar.service";
import { AVATAR_CONTACT_PROVIDER } from "../contacts/avatar-contact-provider";
import type { AvatarContactProvider } from "../contacts/avatar-contact-provider";
import { AvatarInboxService } from "./avatar-inbox.service";
import { AVATAR_INBOX_ENABLED } from "./avatar-inbox.tokens";

/** Shared setup for the WP4 inbox e2e files: a booted app, members with avatars, seeded items. */
export async function bootApp(options: {
  readonly inbox: boolean;
  readonly provider?: AvatarContactProvider;
}): Promise<NestFastifyApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AVATAR_INBOX_ENABLED)
    .useValue(options.inbox);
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

/** A signed-in adult member whose avatar exists (the first read makes it). */
export async function memberWithAvatar(
  app: NestFastifyApplication,
  jurisdiction: "AU" | "ID" = "AU",
): Promise<TestSession> {
  const member = await sessionFor(app, { jurisdiction });
  const made = await app.inject({
    method: "GET",
    url: "/api/avatar/me",
    headers: { cookie: member.cookie },
  });
  expect(made.statusCode, made.body).toBe(200);
  return member;
}

export interface SeedSpec {
  readonly channel?: AvatarInboxChannel;
  readonly body?: string;
  readonly simulated?: boolean;
  readonly senderLabel?: string;
  readonly dedupeKey?: string;
}

/** Writes an item through the one writer, as a later ticket would. */
export async function seedItem(
  app: NestFastifyApplication,
  member: TestSession,
  spec: SeedSpec = {},
): Promise<string> {
  const avatar = await app.get(AvatarService, { strict: false }).find(member.userId);
  if (avatar === null) throw new Error("seedItem: the member has no avatar");
  const { item } = await app.get(AvatarInboxService, { strict: false }).create({
    userId: member.userId,
    region: avatar.region,
    channel: spec.channel ?? "text",
    senderLabel: spec.senderLabel ?? "Demo Cafe",
    body: spec.body ?? "Your free coffee is ready.",
    simulated: spec.simulated ?? true,
    source: "staff_tool",
    ...(spec.dedupeKey === undefined ? {} : { dedupeKey: spec.dedupeKey }),
  });
  return item.id;
}
