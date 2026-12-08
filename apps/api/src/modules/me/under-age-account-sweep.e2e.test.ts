import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../app.module";
import { APP_CONFIG } from "../../config/app-config.module";
import { loadAppConfig } from "../../config/app-config";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import { sessionFor } from "../../shared/testing/session-for";
import type { TestSession } from "../../shared/testing/session-for";
import { UnderAgeAccountSweepJob } from "./under-age-account-sweep.job";

/**
 * The under-age sweep, against the real app and Postgres: a legacy account
 * whose date of birth says under 18 is erased like `DELETE /api/me` erases
 * it, and an adult's rows are not touched. Adults are registered through the
 * real routes; the legacy date of birth is set as the owner, since no route
 * can register one any more.
 */
let app: NestFastifyApplication;
let job: UnderAgeAccountSweepJob;
let offApp: NestFastifyApplication;
let offJob: UnderAgeAccountSweepJob;
const owner: AppDb = createAppDb(process.env["DATABASE_OWNER_URL"] ?? "");

/** The app with `UNDER_AGE_SWEEP` on or off (off is the default). */
async function appWith(enabled: boolean): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue({ ...loadAppConfig(), underAgeSweep: { enabled } })
    .compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  return created;
}

beforeAll(async () => {
  app = await appWith(true);
  job = app.get(UnderAgeAccountSweepJob);
  offApp = await appWith(false);
  offJob = offApp.get(UnderAgeAccountSweepJob);
});

afterAll(async () => {
  await app.close();
  await offApp.close();
});

/** Born `years` whole years before today (UTC) plus `dayOffset` days: the same calendar rule as the sweep. */
async function setBirthDate(userId: string, years: number, dayOffset = 0): Promise<void> {
  await owner.execute(sql`
    UPDATE identity.user_profile
       SET date_of_birth = (timezone('UTC', now())::date - make_interval(years => ${years}))::date + ${dayOffset}::int
     WHERE user_id = ${userId}`);
}

async function rowsFor(userId: string): Promise<{ profile: number; credential: number }> {
  const result = await owner.execute<{ profile: number; credential: number }>(sql`
    SELECT (SELECT count(*)::int FROM identity.user_profile WHERE user_id = ${userId}) AS profile,
           (SELECT count(*)::int FROM identity.credential WHERE user_id = ${userId}) AS credential`);
  return result.rows[0] ?? { profile: -1, credential: -1 };
}

describe("the under-age sweep, UNDER_AGE_SWEEP off (the default)", () => {
  it("is off unless set, and erases nothing: the minor's rows stay", async () => {
    expect(loadAppConfig().underAgeSweep).toEqual({ enabled: false });
    const minor: TestSession = await sessionFor(offApp, { jurisdiction: "AU" });
    await setBirthDate(minor.userId, 16);

    expect(await offJob.sweep()).toEqual({ found: 0, erased: 0, enabled: false });
    expect(await rowsFor(minor.userId)).toEqual({ profile: 1, credential: 1 });
  });
});

describe("the under-age sweep, UNDER_AGE_SWEEP=on", () => {
  it("erases a 16-year-old's profile and credential, and leaves an adult untouched", async () => {
    const minor: TestSession = await sessionFor(app, { jurisdiction: "AU" });
    const adult: TestSession = await sessionFor(app, { jurisdiction: "AU" });
    await setBirthDate(minor.userId, 16);
    expect(await rowsFor(minor.userId)).toEqual({ profile: 1, credential: 1 });

    const result = await job.sweep();

    expect(result.found).toBeGreaterThanOrEqual(1);
    expect(result.erased).toBe(result.found);
    expect(await rowsFor(minor.userId)).toEqual({ profile: 0, credential: 0 });
    expect(await rowsFor(adult.userId)).toEqual({ profile: 1, credential: 1 });
    // The erased account's session no longer reads.
    const me = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: minor.cookie },
    });
    expect(me.statusCode).toBe(401);
  });

  it("keeps someone who turned 18 today and erases someone a day short of it", async () => {
    const turnedEighteen: TestSession = await sessionFor(app, { jurisdiction: "AU" });
    const dayShort: TestSession = await sessionFor(app, { jurisdiction: "AU" });
    await setBirthDate(turnedEighteen.userId, 18);
    await setBirthDate(dayShort.userId, 18, 1);

    await job.sweep();

    expect((await rowsFor(turnedEighteen.userId)).profile).toBe(1);
    expect((await rowsFor(dayShort.userId)).profile).toBe(0);
  });

  it("finds nothing to do when everyone is an adult", async () => {
    await sessionFor(app, { jurisdiction: "AU" });
    await job.sweep();
    expect(await job.sweep()).toEqual({ found: 0, erased: 0, enabled: true });
  });
});
