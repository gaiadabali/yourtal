import { randomUUID } from "node:crypto";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { receiversFor } from "@yourtal/contracts/oidc/event-receivers";
import { AppModule } from "../../app.module";
import { sessionFor } from "../../shared/testing/session-for";

/**
 * Group 3.7 Y2 (docs/29 §5), against the real app and Postgres: a deletion
 * writes one `account-deleted` row for each app the person signed in to and
 * the report shows `connected_apps`.
 */
const DATABASE_URL = process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!;
const OWNER_URL = process.env["DATABASE_OWNER_URL"]!;
const RECEIVERS = receiversFor("dev");

let app: NestFastifyApplication;
let owner: pg.Pool;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = new pg.Pool({ connectionString: OWNER_URL || DATABASE_URL, max: 2 });
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

/** The person has signed in to every receiving app. */
async function signedIn(userId: string): Promise<string[]> {
  const subs: string[] = [];
  for (const receiver of RECEIVERS) {
    const sub = `sub-${randomUUID()}`;
    subs.push(sub);
    await owner.query(`INSERT INTO oidc.subject (sector, user_id, sub) VALUES ($1, $2, $3)`, [
      receiver.sector,
      userId,
      sub,
    ]);
  }
  return subs;
}

async function outbox(subs: string[]) {
  const { rows } = await owner.query<{
    client_id: string;
    event_type: string;
    payload: Record<string, Record<string, unknown>>;
  }>(
    `SELECT client_id, event_type, payload FROM oidc.event_outbox WHERE sub = ANY($1) ORDER BY client_id`,
    [subs],
  );
  return rows;
}

const oidcRows = async (userId: string): Promise<number> =>
  (
    await owner.query(
      `SELECT 1 FROM oidc.subject WHERE user_id = $1 UNION ALL SELECT 1 FROM oidc.app_consent WHERE user_id = $1`,
      [userId],
    )
  ).rowCount ?? 0;

const DELETED = "urn:yourtal:event:account-deleted";
const ENDED = "urn:yourtal:event:access-ended";

describe("deleting an account tells the apps", () => {
  it("self-delete: one account-deleted row per app, the report shows connected_apps, oidc rows gone", async () => {
    const session = await sessionFor(app, { jurisdiction: "AU" });
    const subs = await signedIn(session.userId);

    const response = await app.inject({
      method: "DELETE",
      url: "/api/me",
      headers: { cookie: session.cookie, "idempotency-key": randomUUID() },
    });
    expect(response.statusCode, response.body).toBe(200);
    const report = response.json<{
      complete: boolean;
      results: { domain: string; outcome: { status: string; records?: number } }[];
    }>();
    expect(report.complete).toBe(true);
    expect(report.results.find((result) => result.domain === "connected_apps")?.outcome).toEqual({
      status: "erased",
      records: 2 * RECEIVERS.length,
    });

    const rows = await outbox(subs);
    expect(rows.map((row) => [row.client_id, row.event_type])).toEqual(
      RECEIVERS.map((receiver) => [receiver.clientId, DELETED]).sort(),
    );
    expect(await oidcRows(session.userId)).toBe(0);
  });
});
