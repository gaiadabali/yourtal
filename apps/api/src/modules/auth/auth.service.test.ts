import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Logger } from "@nestjs/common";
import { Redis } from "ioredis";
import { desc, eq } from "drizzle-orm";
import pg from "pg";
import { err, ok } from "neverthrow";
import { createEmailDriver, createSimulatedEmail } from "@yourtal/drivers/email";
import type { EmailDriver, EmailMessage } from "@yourtal/drivers/email";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import { PostgresSimOutboxStore } from "../../shared/drivers/postgres-sim-outbox-store";
import type { AppConfig } from "../../config/app-config";
import { DrizzleUserProfileRepository } from "../identity/persistence/drizzle-user-profile.repository";
import type { UserProfileRepository } from "../identity/persistence/user-profile.repository";
import { DrizzleStaffRoleReader } from "../identity/persistence/drizzle-staff-role-reader";
import { DrizzleGodConsentRepository } from "../identity/persistence/god-consent.repository";
import type { RegisterProfile } from "./auth.service";
import { AuthService } from "./auth.service";
import { DevTokenAccess } from "./dev-token-access";
import { SessionService } from "./session/session.service";
import { SessionIssuer } from "./session/session-issuer";
import { InMemoryFactorStore } from "./factors/factor-store";
import { RecordingFactorNotifier } from "./factors/factor-notifier";
import { FactorWindow } from "./factors/factor-window";
import { DrizzlePasskeyRepository } from "./persistence/drizzle-passkey.repository";
import { SecondFactorGate } from "./factors/second-factor-gate";
import type { PasswordSignIn } from "./factors/second-factor-gate";
import { TotpService } from "./factors/totp.service";
import {
  ThrottleService,
  ACCOUNT_THROTTLE_LIMITS,
  SOURCE_THROTTLE_LIMITS,
} from "./throttle/throttle.service";
import { PASSWORD_CREDENTIAL_KIND } from "./persistence/credential.repository";
import { DrizzleCredentialRepository } from "./persistence/drizzle-credential.repository";
import { DrizzleSessionRepository } from "./persistence/drizzle-session.repository";
import { DrizzleVerificationTokenRepository } from "./persistence/drizzle-verification-token.repository";
import { sessions as sessionsTable } from "./persistence/schema/session.table";
import { verificationTokens as verificationTokensTable } from "./persistence/schema/verification-token.table";
import { hashPassword } from "./crypto/password-hash";
import { hashOpaqueToken, issueOpaqueToken } from "./crypto/opaque-token";

/**
 * `AuthService`, against the REAL Postgres and REAL Valkey this app runs
 * against everywhere else in `apps/api` (`TEST_DATABASE_URL`,
 * `env.schema.test.ts`'s own default for `REDIS_URL`) — not fakes. This
 * ticket's own verification bar is "prove it by breaking it, not by
 * reading it", so every test below either breaks a property directly
 * (reads the stored session row and checks it is not the raw token; feeds
 * back a tampered token; drives the throttle past its limit) or asserts a
 * concrete refusal reason — never `expect(x).not.toBe(...)` alone, which
 * would pass on an unrelated failure just as happily as on the real one.
 *
 * A helper `registerOk`/`loginAttempt` below wraps every setup call that
 * this file does not itself assert on — `must-use-result` (this repo's own
 * ESLint rule, YT-0500/docs/13b §4) refuses to let a `Result` go unread
 * even in a test, and `void (await ...)` at each call site would say
 * "discarding is intended" about calls whose failure WOULD in fact be a
 * bug in the fixture. The helpers assert success once, centrally, instead.
 */
// No literal fallback (YT-0571): `vitest.config.ts`'s `setupFiles` already
// refuses to run this suite unless `DATABASE_URL` names a `yourtal_test_*`
// database, so it is as safe a fallback here as `TEST_DATABASE_URL`.
const DATABASE_URL = process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!;
const REDIS_URL = process.env["REDIS_URL"] ?? "redis://127.0.0.1:26379";

const CONFIG = {
  nodeEnv: "test",
  // 1.5.e / F12: real values, not just cast around — SessionService reads
  // these at runtime now, so a fixture that only satisfied the TYPE and
  // not the SHAPE would crash the moment a test actually issued a session.
  session: {
    consumerIdleTtlMs: 30 * 24 * 60 * 60 * 1000,
    consumerAbsoluteTtlMs: 90 * 24 * 60 * 60 * 1000,
    staffAbsoluteTtlMs: 12 * 60 * 60 * 1000,
  },
} as unknown as AppConfig;

const db = createAppDb(DATABASE_URL);
const redis = new Redis(REDIS_URL);

const credentials = new DrizzleCredentialRepository(db);
const sessionRepo = new DrizzleSessionRepository(db);
const verificationTokens = new DrizzleVerificationTokenRepository(db);
const profiles = new DrizzleUserProfileRepository(db);
const staffRoles = new DrizzleStaffRoleReader(db);
const godConsents = new DrizzleGodConsentRepository(db);
const sessionService = new SessionService(sessionRepo, CONFIG);
const throttle = new ThrottleService(redis);
const devTokenAccess = new DevTokenAccess();
const sessionIssuer = new SessionIssuer(staffRoles, sessionService, db, profiles);
const secondFactor = new SecondFactorGate(
  new TotpService(CONFIG, credentials, new InMemoryFactorStore(), throttle),
  sessionIssuer,
  new InMemoryFactorStore(),
  new RecordingFactorNotifier(),
  new FactorWindow(credentials, new DrizzlePasskeyRepository(db)),
);
// The real simulated driver (1.6.a) against its default in-memory store —
// fine for every test below except the one that checks `platform.sim_outbox`
// itself, which needs the Postgres-backed one (`pgPool`/`authWithRealEmail`,
// declared with that test).
const emailDriver = createSimulatedEmail();
const auth = new AuthService(
  CONFIG,
  db,
  credentials,
  verificationTokens,
  profiles,
  sessionIssuer,
  sessionService,
  throttle,
  devTokenAccess,
  emailDriver,
  secondFactor,
  godConsents,
);

const pgPool = new pg.Pool({ connectionString: DATABASE_URL, max: 2 });

/** An ordinary adult registration profile — 1.4.c's required fields, with sane defaults. */
const ADULT_PROFILE: RegisterProfile = {
  region: "AU",
  locale: "en-AU",
  displayName: "Auth Test",
  dateOfBirth: "1990-01-01",
  timezone: "Australia/Sydney",
  acceptGodNotice: true,
};

function freshEmail(): string {
  return `auth-test-${randomUUID()}@example.com`;
}

/**
 * A unique per-call "source" for the throttle to key on. Not a real IPv4 —
 * `ThrottleService` treats it as an opaque string — and deliberately NOT
 * `203.0.113.x` with one random octet: 255 buckets across a dozen call
 * sites in this file collide constantly (the birthday problem, found by
 * running this suite rather than by reasoning about it), and a collision
 * silently merges two tests' throttle counters into one shared bucket.
 */
function randomIp(): string {
  return `test-source-${randomUUID()}`;
}

/** No account here has an authenticator app, so a correct password is a session. */
function sessionOf(signIn: PasswordSignIn): { token: string; userId: string } {
  if (signIn.kind !== "session") throw new Error("expected a session, got a code step");
  return signIn;
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Registers an account and asserts it actually succeeded — a fixture
 * helper failing silently would make every test built on it meaningless. */
async function registerOk(email: string, password: string): Promise<void> {
  const result = await auth.register(email, password, ADULT_PROFILE, new Date());
  expect(result.isOk()).toBe(true);
}

/** A login attempt whose outcome this particular call site does not care
 * about (only that the counters it drives get bumped) — still reads the
 * `Result` so `must-use-result` has something other than a bare call to
 * approve of. */
async function attemptLogin(email: string, password: string, ip: string): Promise<boolean> {
  const result = await auth.login(email, password, ip, new Date());
  return result.isOk();
}

afterAll(async () => {
  redis.disconnect();
  await pgPool.end();
});

describe("register", () => {
  it("creates a credential and refuses a second registration for the same email", async () => {
    const email = freshEmail();
    const first = await auth.register(
      email,
      "correct-horse-battery-staple",
      ADULT_PROFILE,
      new Date(),
    );
    expect(first.isOk()).toBe(true);

    const second = await auth.register(
      email,
      "a-totally-different-password",
      ADULT_PROFILE,
      new Date(),
    );
    expect(second.isErr()).toBe(true);
    expect(second.isErr() && second.error.type).toBe("email_already_registered");
  });

  it("never stores the plaintext password", async () => {
    const email = freshEmail();
    const password = "correct-horse-battery-staple";
    await registerOk(email, password);

    const row = await credentials.findByKindAndIdentifier("password", email);
    expect(row).not.toBeNull();
    expect(row?.secretHash).not.toContain(password);
    expect(row?.secretHash.startsWith("$argon2id$")).toBe(true);
    // `user_id` is opaque now — prove it, rather than assume it: it must
    // not be (or contain) the email this credential was registered with.
    expect(row?.userId).not.toBe(email);
    expect(row?.userId).not.toContain("@");
  });
});

describe("register — 2.5/F31: credential and profile are one transaction", () => {
  it("a profile-write failure rolls the credential insert back too, so the same email registers again immediately", async () => {
    const email = freshEmail();
    const failingProfiles: UserProfileRepository = {
      create: () => Promise.reject(new Error("simulated profile write failure (2.5/F31 test)")),
      findByUserId: () => Promise.resolve(null),
      update: () => Promise.resolve(),
      setParentConsentStatus: () => Promise.resolve(),
    };
    // A second AuthService instance sharing every real collaborator except
    // the profile repository — proves the ROLLBACK, not just that a broken
    // profile repository makes register() fail (that much would be true
    // even without a shared transaction).
    const authWithFailingProfile = new AuthService(
      CONFIG,
      db,
      credentials,
      verificationTokens,
      failingProfiles,
      sessionIssuer,
      sessionService,
      throttle,
      devTokenAccess,
      emailDriver,
      secondFactor,
      godConsents,
    );

    const failed = await authWithFailingProfile.register(
      email,
      "correct-horse-battery-staple",
      ADULT_PROFILE,
      new Date(),
    );
    expect(failed.isErr()).toBe(true);
    expect(failed.isErr() && failed.error.type).toBe("persistence_failed");

    // The credential insert that ran INSIDE the same transaction as the
    // failed profile write must not have survived it — this is the F31 gap
    // this fix closes, proved by reading the row back rather than trusting
    // the Result alone.
    const strandedCredential = await credentials.findByKindAndIdentifier("password", email);
    expect(strandedCredential).toBeNull();

    // The real `auth` (working profile repository) can register the SAME
    // email right away — nothing about the failed attempt is still there
    // to conflict with it.
    const retried = await auth.register(
      email,
      "a-second-attempt-password",
      ADULT_PROFILE,
      new Date(),
    );
    expect(retried.isOk()).toBe(true);
  });
});

describe("9.1.b: the GOD Group Privacy Notice at registration", () => {
  it("refuses a new adult account without the tick, and writes nothing", async () => {
    const email = freshEmail();
    const { acceptGodNotice: _tick, ...withoutTick } = ADULT_PROFILE;
    const result = await auth.register(email, "the-original-password", withoutTick, new Date());
    expect(result.isErr() && result.error.type).toBe("god_notice_required");

    const unticked = await auth.register(
      email,
      "the-original-password",
      { ...ADULT_PROFILE, acceptGodNotice: false },
      new Date(),
    );
    expect(unticked.isErr() && unticked.error.type).toBe("god_notice_required");

    expect(await credentials.findByKindAndIdentifier(PASSWORD_CREDENTIAL_KIND, email)).toBeNull();
  });

  it("records the adult's acceptance with the account", async () => {
    const result = await auth.register(
      freshEmail(),
      "the-original-password",
      ADULT_PROFILE,
      new Date(),
    );
    if (result.isErr()) throw new Error(`register failed: ${result.error.type}`);

    expect(await godConsents.current(result.value.userId)).toMatchObject({
      userId: result.value.userId,
      region: "AU",
      noticeId: "god-group-notice",
      noticeVersion: "1.1",
      decision: "accepted",
      method: "registration",
      track: "adult",
    });
  });
});

describe("registration is 18+ only", () => {
  const underAge = (years: number): string =>
    `${String(new Date().getUTCFullYear() - years)}-06-15`;

  it("refuses a 16-year-old with below_minimum_age and writes nothing", async () => {
    const email = freshEmail();
    const result = await auth.register(
      email,
      "the-original-password",
      { ...ADULT_PROFILE, dateOfBirth: underAge(16) },
      new Date(),
    );
    expect(result.isErr() && result.error.type).toBe("below_minimum_age");
    expect(await credentials.findByKindAndIdentifier(PASSWORD_CREDENTIAL_KIND, email)).toBeNull();
  });

  it("refuses the day before the 18th birthday and accepts the 18th birthday itself", async () => {
    const now = new Date("2026-12-08T10:00:00Z");
    const dayBefore = await auth.register(
      freshEmail(),
      "the-original-password",
      { ...ADULT_PROFILE, dateOfBirth: "2008-12-09" },
      now,
    );
    expect(dayBefore.isErr() && dayBefore.error.type).toBe("below_minimum_age");

    const onTheDay = await auth.register(
      freshEmail(),
      "the-original-password",
      { ...ADULT_PROFILE, dateOfBirth: "2008-12-08" },
      now,
    );
    expect(onTheDay.isOk()).toBe(true);
  });

  it("refuses under 18 before the notice tick is even looked at", async () => {
    const { acceptGodNotice: _tick, ...withoutTick } = ADULT_PROFILE;
    const result = await auth.register(
      freshEmail(),
      "the-original-password",
      { ...withoutTick, dateOfBirth: underAge(15) },
      new Date(),
    );
    expect(result.isErr() && result.error.type).toBe("below_minimum_age");
  });
});

describe("a legacy under-18 account cannot sign in", () => {
  /** An account made before the 18+ rule: a credential and a profile with a 16-year-old's date of birth. */
  async function legacyUnderAge(password: string): Promise<{ email: string; userId: string }> {
    const email = freshEmail();
    const userId = randomUUID();
    await credentials.create({
      userId,
      kind: PASSWORD_CREDENTIAL_KIND,
      identifier: email,
      secretHash: await hashPassword(password),
    });
    await profiles.create({
      userId,
      region: "AU",
      displayLocale: "en-AU",
      displayName: "Legacy Under",
      dateOfBirth: `${String(new Date().getUTCFullYear() - 16)}-06-15`,
      timezone: "Australia/Sydney",
    });
    return { email, userId };
  }

  it("refuses a correct password with the same answer as a wrong one, and issues no session", async () => {
    const password = "correct-horse-battery-staple";
    const { email, userId } = await legacyUnderAge(password);

    const result = await auth.login(email, password, randomIp(), new Date());
    expect(result.isErr() && result.error.type).toBe("invalid_credentials");
    const rows = await db.select().from(sessionsTable).where(eq(sessionsTable.userId, userId));
    expect(rows).toEqual([]);
  });

  it("refuses to reset the password of an under-18 account", async () => {
    const { userId } = await legacyUnderAge("correct-horse-battery-staple");
    const { token, hash } = issueOpaqueToken();
    await verificationTokens.create({
      id: hash,
      userId,
      purpose: "password_reset",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const result = await auth.confirmPasswordReset(token, "a-brand-new-password", new Date());
    expect(result.isErr() && result.error.type).toBe("token_invalid");
  });

  it("an adult account still signs in", async () => {
    const email = freshEmail();
    await registerOk(email, "correct-horse-battery-staple");
    const result = await auth.login(email, "correct-horse-battery-staple", randomIp(), new Date());
    expect(result.isOk()).toBe(true);
  });
});

describe("login", () => {
  it("issues a token whose STORED session id is not the token itself", async () => {
    const email = freshEmail();
    const password = "correct-horse-battery-staple";
    await registerOk(email, password);

    const result = await auth.login(email, password, randomIp(), new Date());
    expect(result.isOk()).toBe(true);
    if (!result.isOk()) return;

    const { token } = sessionOf(result.value);
    // Broken, not read: look up the row Postgres actually holds and prove
    // the raw token is not recoverable from it.
    const expectedHash = hashOpaqueToken(token);
    const [row] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, expectedHash));
    expect(row).toBeDefined();
    expect(row?.id).not.toBe(token);
    expect(row?.id).toBe(expectedHash);
    expect(JSON.stringify(row)).not.toContain(token);
    // `user_id` is opaque — the stored session row must not carry the
    // email this account registered with, in any form.
    expect(JSON.stringify(row)).not.toContain(email);
    expect(row?.userId).not.toContain("@");
  });

  it("refuses a wrong password and a nonexistent account identically", async () => {
    const email = freshEmail();
    await registerOk(email, "correct-horse-battery-staple");
    const ip = randomIp();

    const wrongPassword = await auth.login(email, "not-the-password", ip, new Date());
    const noSuchAccount = await auth.login(freshEmail(), "not-the-password", ip, new Date());

    expect(wrongPassword.isErr() && wrongPassword.error.type).toBe("invalid_credentials");
    expect(noSuchAccount.isErr() && noSuchAccount.error.type).toBe("invalid_credentials");
  });

  it("locks out the ACCOUNT after repeated failures, independently of source", async () => {
    const email = freshEmail();
    await registerOk(email, "correct-horse-battery-staple");
    const attackerIp = randomIp();

    for (let i = 0; i < ACCOUNT_THROTTLE_LIMITS.maxAttempts; i += 1) {
      const attempt = await auth.login(email, "still-not-the-password", attackerIp, new Date());
      expect(attempt.isErr() && attempt.error.type).toBe("invalid_credentials");
    }

    // The NEXT attempt — even with the CORRECT password — is throttled, not
    // authenticated. A lockout that only blocks wrong passwords is not a
    // lockout at all.
    const blocked = await auth.login(email, "correct-horse-battery-staple", attackerIp, new Date());
    expect(blocked.isErr()).toBe(true);
    expect(blocked.isErr() && blocked.error.type).toBe("throttled");

    // A DIFFERENT account, attempted from the SAME source, is unaffected —
    // proving the account lock is per-account, not a blanket source ban.
    const otherEmail = freshEmail();
    await registerOk(otherEmail, "a-different-password-entirely");
    const otherAccount = await auth.login(
      otherEmail,
      "a-different-password-entirely",
      attackerIp,
      new Date(),
    );
    expect(otherAccount.isOk()).toBe(true);
  });

  it("locks out the SOURCE after repeated failures across DIFFERENT accounts", async () => {
    const attackerIp = randomIp();

    // A DISTINCT, never-registered email on every single attempt — each
    // one is a fresh "account" from the throttle's point of view, so no
    // individual account ever gets anywhere near its OWN limit
    // (`ACCOUNT_THROTTLE_LIMITS.maxAttempts`, five). What accumulates is
    // only the source counter, which is exactly the property this test is
    // about: one attacker trying many different accounts from one place.
    for (let i = 0; i <= SOURCE_THROTTLE_LIMITS.maxAttempts; i += 1) {
      const succeeded = await attemptLogin(freshEmail(), "nope", attackerIp);
      expect(succeeded).toBe(false);
    }

    // A brand-new, never-before-tried account, from the SAME source, gets
    // throttled purely on the strength of the source counter.
    const freshTarget = freshEmail();
    await registerOk(freshTarget, "another-irrelevant-password");
    const blocked = await auth.login(
      freshTarget,
      "another-irrelevant-password",
      attackerIp,
      new Date(),
    );
    expect(blocked.isErr() && blocked.error.type).toBe("throttled");

    // The SAME never-tried account, from a DIFFERENT source, succeeds —
    // proving this was the source limit, not some other coincidence.
    const otherIp = randomIp();
    const stillFine = await auth.login(
      freshTarget,
      "another-irrelevant-password",
      otherIp,
      new Date(),
    );
    expect(stillFine.isOk()).toBe(true);
  });

  it("a genuine success clears the account counter but leaves the source counter alone", async () => {
    const email = freshEmail();
    const password = "correct-horse-battery-staple";
    await registerOk(email, password);
    const ip = randomIp();

    const firstFailed = await attemptLogin(email, "wrong-once", ip);
    const secondFailed = await attemptLogin(email, "wrong-twice", ip);
    expect(firstFailed).toBe(false);
    expect(secondFailed).toBe(false);
    const success = await auth.login(email, password, ip, new Date());
    expect(success.isOk()).toBe(true);

    const accountCounter = await redis.get(`yt:auth:throttle:account:${sha256(email)}`);
    expect(accountCounter).toBeNull();

    const sourceCounter = await redis.get(`yt:auth:throttle:source:${ip}`);
    // The source counter is NOT cleared by the same success — it recorded
    // two real failures and a login-clears-account rule must not erase them.
    expect(sourceCounter).toBe("2");
  });
});

describe("session lifecycle — validated by breaking it, not reading it", () => {
  it("an expired session is refused even though it was never revoked", async () => {
    const userId = `expired-${randomUUID()}`;
    const { token, hash } = issueOpaqueToken();
    await sessionRepo.create({
      id: hash,
      userId,
      absoluteExpiresAt: new Date(Date.now() - 1000),
      amr: ["pwd"],
      signedInAt: new Date(),
    });

    const result = await sessionService.validateAndTouch(token, new Date());
    expect(result.valid).toBe(false);
    expect(!result.valid && result.reason).toBe("expired");
  });

  it("a revoked session is refused, and stays refused", async () => {
    const userId = `revoked-${randomUUID()}`;
    const token = await sessionService.issue(userId, new Date(), "consumer", ["pwd"]);

    const beforeRevoke = await sessionService.validateAndTouch(token, new Date());
    expect(beforeRevoke.valid).toBe(true);

    await sessionService.revoke(token, new Date());
    const afterRevoke = await sessionService.validateAndTouch(token, new Date());
    expect(afterRevoke.valid).toBe(false);
    expect(!afterRevoke.valid && afterRevoke.reason).toBe("revoked");

    // Revoking an ALREADY-revoked session must not throw and must not
    // resurrect it — idempotent by construction.
    await sessionService.revoke(token, new Date());
    const stillRevoked = await sessionService.validateAndTouch(token, new Date());
    expect(stillRevoked.valid).toBe(false);
  });

  it("a session id cannot be forged by editing the token", async () => {
    const userId = `forge-${randomUUID()}`;
    const token = await sessionService.issue(userId, new Date(), "consumer", ["pwd"]);
    const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");

    const result = await sessionService.validateAndTouch(tampered, new Date());
    expect(result.valid).toBe(false);
    expect(!result.valid && result.reason).toBe("not_found");
  });

  it("rotation on privilege change revokes every OTHER session for the user", async () => {
    const email = freshEmail();
    const password = "correct-horse-battery-staple";
    await registerOk(email, password);

    const loginA = await auth.login(email, password, randomIp(), new Date());
    const loginB = await auth.login(email, password, randomIp(), new Date());
    if (!loginA.isOk() || !loginB.isOk()) {
      expect(loginA.isOk()).toBe(true);
      expect(loginB.isOk()).toBe(true);
      return;
    }

    const changed = await auth.changePassword(
      sessionOf(loginA.value).token,
      password,
      "a-brand-new-password-entirely",
      new Date(),
    );
    expect(changed.isOk()).toBe(true);

    // Session B, minted before the change and never itself presented to
    // `changePassword`, is now dead.
    const stillB = await sessionService.validateAndTouch(sessionOf(loginB.value).token, new Date());
    expect(stillB.valid).toBe(false);
    expect(!stillB.valid && stillB.reason).toBe("revoked");

    // Session A's OWN original token is revoked too — the caller is handed
    // a FRESH one rather than keeping the old one alive.
    const stillA = await sessionService.validateAndTouch(sessionOf(loginA.value).token, new Date());
    expect(stillA.valid).toBe(false);

    if (changed.isOk()) {
      const fresh = await sessionService.validateAndTouch(changed.value.token, new Date());
      expect(fresh.valid).toBe(true);
    }
  });
});

describe("password reset — single-use, and a replay is refused", () => {
  it("a reset token can be consumed exactly once; a wrong presentation, a replay and a forgery are all refused the SAME way", async () => {
    const email = freshEmail();
    await registerOk(email, "the-original-password");

    const credential = await credentials.findByKindAndIdentifier(PASSWORD_CREDENTIAL_KIND, email);
    expect(credential).not.toBeNull();
    const userId = credential?.userId ?? "";

    const requested = await auth.requestPasswordReset(email, new Date());
    expect(requested.isOk()).toBe(true);

    // The seam, not a log scrape: `peekToken` is development/test-only and
    // lives on `DevTokenAccess`, never on `AuthService` — see
    // `dev-token-access.ts`'s own doc. This is still the IDENTICAL real
    // token `deliver()` minted, not a fabricated stand-in — the replay
    // assertion below depends on that.
    const realToken = devTokenAccess.peekToken("password_reset", userId, Date.now()) ?? "";
    expect(realToken.length).toBeGreaterThan(0);

    // `user_id` is opaque — the stored verification-token row must not
    // carry the email this reset was requested for, in any form. Read
    // BEFORE consuming, since consume mutates the row.
    const [tokenRow] = await db
      .select()
      .from(verificationTokensTable)
      .where(eq(verificationTokensTable.id, hashOpaqueToken(realToken)));
    expect(tokenRow).toBeDefined();
    expect(JSON.stringify(tokenRow)).not.toContain(email);
    expect(tokenRow?.userId).not.toContain("@");

    // wrong-verify: a tampered presentation of the REAL token is refused,
    // and — critically — must NOT consume it, so the right-verify below
    // still succeeds.
    const tampered = realToken.slice(0, -1) + (realToken.endsWith("A") ? "B" : "A");
    const wrongVerify = await auth.confirmPasswordReset(tampered, "irrelevant", new Date());
    expect(wrongVerify.isErr() && wrongVerify.error.type).toBe("token_invalid");

    // right-verify: the identical real token.
    const first = await auth.confirmPasswordReset(
      realToken,
      "a-brand-new-reset-password",
      new Date(),
    );
    expect(first.isOk()).toBe(true);

    // replay: the SAME real token, presented again after it was consumed.
    const replay = await auth.confirmPasswordReset(realToken, "yet-another-password", new Date());
    expect(replay.isErr() && replay.error.type).toBe("token_invalid");

    // a pure forgery — a token nobody ever issued — collapses to the exact
    // same refusal as the replay above at this boundary, even though the
    // two are internally distinguished (proven in the repository test
    // below): a caller cannot tell a forgery from a replay by probing.
    const neverIssued = await auth.confirmPasswordReset(
      "not-a-real-token-nobody-ever-issued",
      "irrelevant",
      new Date(),
    );
    expect(neverIssued.isErr() && neverIssued.error.type).toBe("token_invalid");
    expect(wrongVerify.isErr() && wrongVerify.error.type).toBe(
      neverIssued.isErr() ? neverIssued.error.type : undefined,
    );
    expect(replay.isErr() && replay.error.type).toBe(
      neverIssued.isErr() ? neverIssued.error.type : undefined,
    );
  });

  it("the repository tells a replay apart from a token that never existed", async () => {
    const userId = `resettoken-${randomUUID()}`;
    const { hash } = issueOpaqueToken();
    await verificationTokens.create({
      id: hash,
      userId,
      purpose: "password_reset",
      expiresAt: new Date(Date.now() + 60_000),
    });

    const first = await verificationTokens.consume(hash, "password_reset", new Date());
    expect(first.consumed).toBe(true);

    const replay = await verificationTokens.consume(hash, "password_reset", new Date());
    expect(replay.consumed).toBe(false);
    const replayRefusal = !replay.consumed ? replay.refusal : undefined;
    expect(replayRefusal).toBe("already_consumed");

    const { hash: neverIssuedHash } = issueOpaqueToken();
    const neverExisted = await verificationTokens.consume(
      neverIssuedHash,
      "password_reset",
      new Date(),
    );
    expect(neverExisted.consumed).toBe(false);
    const neverExistedRefusal = !neverExisted.consumed ? neverExisted.refusal : undefined;
    expect(neverExistedRefusal).toBe("not_found");

    // The load-bearing assertion: these are NOT the same refusal, even
    // though the HTTP boundary later collapses both to one message.
    expect(replayRefusal).not.toBe(neverExistedRefusal);
  });

  it("an expired-but-unconsumed token is refused, and distinguishably from a replay", async () => {
    const userId = `expiredtoken-${randomUUID()}`;
    const { hash } = issueOpaqueToken();
    await verificationTokens.create({
      id: hash,
      userId,
      purpose: "email_verification",
      expiresAt: new Date(Date.now() - 1000),
    });

    const result = await verificationTokens.consume(hash, "email_verification", new Date());
    expect(result.consumed).toBe(false);
    const refusal = !result.consumed ? result.refusal : undefined;
    expect(refusal).toBe("expired");
  });
});

describe("email verification — 1.4.e stores verified_at, not just a consumed timestamp", () => {
  it("confirming a real verification token sets identity.credential.verified_at for that credential", async () => {
    const email = freshEmail();
    await registerOk(email, "the-original-password");

    const credential = await credentials.findByKindAndIdentifier(PASSWORD_CREDENTIAL_KIND, email);
    expect(credential).not.toBeNull();
    const userId = credential?.userId ?? "";
    // Freshly registered, unverified: the column this test exists to prove
    // gets set must start out NULL, or a pass here would prove nothing.
    expect(credential?.verifiedAt).toBeNull();

    const loggedIn = await auth.login(email, "the-original-password", randomIp(), new Date());
    expect(loggedIn.isOk()).toBe(true);
    const sessionToken = loggedIn.isOk() ? sessionOf(loggedIn.value).token : "";

    const requested = await auth.requestEmailVerification(sessionToken, new Date());
    expect(requested.isOk()).toBe(true);

    // Same seam as the password-reset test above: the IDENTICAL real token
    // `deliver()` minted, not a fabricated stand-in.
    const realToken = devTokenAccess.peekToken("email_verification", userId, Date.now()) ?? "";
    expect(realToken.length).toBeGreaterThan(0);

    const confirmed = await auth.confirmEmailVerification(realToken, new Date());
    expect(confirmed.isOk()).toBe(true);

    // The actual DB round trip 1.4.e is about: re-read the row, do not trust
    // the service call's success alone.
    const verified = await credentials.findByUserAndKind(userId, PASSWORD_CREDENTIAL_KIND);
    expect(verified?.verifiedAt).toBeInstanceOf(Date);

    // A replay of the same (now-consumed) token is refused, same as password
    // reset — and does not disturb the `verified_at` the first confirmation
    // already set.
    const replay = await auth.confirmEmailVerification(realToken, new Date());
    expect(replay.isErr() && replay.error.type).toBe("token_invalid");
    const stillVerified = await credentials.findByUserAndKind(userId, PASSWORD_CREDENTIAL_KIND);
    expect(stillVerified?.verifiedAt).toEqual(verified?.verifiedAt);
  });
});

describe("1.6.a: deliver() actually sends, against the real platform.sim_outbox", () => {
  it("a requested email verification lands in the outbox with the recipient, category and token", async () => {
    // A dedicated `AuthService` sharing every other real dependency, but
    // with the Postgres-backed `EmailDriver` production actually uses —
    // `emailDriver` above is real too, just against its in-memory store,
    // which this specific assertion (a row in `platform.sim_outbox`) cannot
    // see.
    const outboxStore = new PostgresSimOutboxStore(pgPool);
    const realEmailDriver = createEmailDriver("simulated", {}, undefined, outboxStore);
    const authWithRealEmail = new AuthService(
      CONFIG,
      db,
      credentials,
      verificationTokens,
      profiles,
      sessionIssuer,
      sessionService,
      throttle,
      devTokenAccess,
      realEmailDriver,
      secondFactor,
      godConsents,
    );

    const emailAddress = freshEmail();
    const registered = await authWithRealEmail.register(
      emailAddress,
      "the-original-password",
      ADULT_PROFILE,
      new Date(),
    );
    expect(registered.isOk()).toBe(true);

    const loggedIn = await authWithRealEmail.login(
      emailAddress,
      "the-original-password",
      randomIp(),
      new Date(),
    );
    expect(loggedIn.isOk()).toBe(true);
    const sessionToken = loggedIn.isOk() ? sessionOf(loggedIn.value).token : "";
    const userId = loggedIn.isOk() ? sessionOf(loggedIn.value).userId : "";

    const requested = await authWithRealEmail.requestEmailVerification(sessionToken, new Date());
    expect(requested.isOk()).toBe(true);

    const realToken = devTokenAccess.peekToken("email_verification", userId, Date.now()) ?? "";
    const { rows } = await pgPool.query<{
      recipient: string;
      category: string;
      region: string;
      metadata: { token?: string };
    }>(
      `SELECT recipient, category, region, metadata FROM platform.sim_outbox
        WHERE boundary = 'email' AND recipient = $1`,
      [emailAddress],
    );
    // Two sends: registration's own (1.3.c) and the explicit request above.
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.category)).toEqual(["email_verification", "email_verification"]);
    expect(rows.every((row) => row.region === ADULT_PROFILE.region)).toBe(true);
    // The token in the outbox is the SAME real token `devTokenAccess` has —
    // one delivery, recorded to both seams, not two different values.
    expect(rows.map((row) => row.metadata.token)).toContain(realToken);
  });
});

describe("1.5.e: a staff account gets the 12h session ceiling, not the consumer's 90 days", () => {
  it("login for a userId holding identity.staff_role issues a session whose absoluteExpiresAt is ~12h out", async () => {
    const email = freshEmail();
    await registerOk(email, "the-original-password");
    const credential = await credentials.findByKindAndIdentifier(PASSWORD_CREDENTIAL_KIND, email);
    const userId = credential?.userId ?? "";

    // `identity.credential`'s own grant covers SELECT/INSERT/UPDATE/DELETE
    // for `yourtal_app`, but `identity.staff_role` is SELECT-only (1.5.b) —
    // written only by `pnpm staff:add`, against the owner connection. This
    // is that same connection, scoped to this one test's fixture the same
    // way `pnpm staff:add` itself is scoped to one grant at a time.
    const ownerUrl = process.env["DATABASE_OWNER_URL"];
    expect(ownerUrl, "DATABASE_OWNER_URL must be set (with-test-db.mjs sets it)").toBeDefined();
    const ownerPool = new pg.Pool({ connectionString: ownerUrl, max: 1 });
    try {
      await ownerPool.query(
        `INSERT INTO identity.staff_role (user_id, role, granted_by) VALUES ($1, 'support', 'test-fixture')`,
        [userId],
      );
    } finally {
      await ownerPool.end();
    }

    const loggedIn = await auth.login(email, "the-original-password", randomIp(), new Date());
    expect(loggedIn.isOk()).toBe(true);

    // `register` already issued ONE (consumer) session before the staff_role
    // row existed; `login` just now issued a SECOND one, which is the one
    // that should reflect it — hence newest first, not the oldest.
    const [row] = await db
      .select({
        absoluteExpiresAt: sessionsTable.absoluteExpiresAt,
        createdAt: sessionsTable.createdAt,
      })
      .from(sessionsTable)
      .where(eq(sessionsTable.userId, userId))
      .orderBy(desc(sessionsTable.createdAt))
      .limit(1);
    expect(row).toBeDefined();
    const lifetimeMs = (row?.absoluteExpiresAt.getTime() ?? 0) - (row?.createdAt.getTime() ?? 0);
    // ~12h (43_200_000ms), not ~90 days (7_776_000_000ms) — a wide but
    // unambiguous band: proving "closer to 12h than to 90 days" is the
    // whole point, not pinning an exact millisecond.
    expect(lifetimeMs).toBeGreaterThan(11 * 60 * 60 * 1000);
    expect(lifetimeMs).toBeLessThan(13 * 60 * 60 * 1000);
  });
});

describe("the raw token never reaches a logger", () => {
  it("issue -> wrong-verify -> right-verify -> replay never prints the token, on console or the Nest logger", async () => {
    // All five `console.*` methods AND every level `Logger` exposes —
    // "a different log level on the same logger is not a different
    // destination", so proving absence means capturing everything a
    // logging call of any shape could reach, not just the one method the
    // old code happened to use.
    const calls: unknown[] = [];
    const consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        calls.push(args);
      }),
    );
    /* eslint-disable @typescript-eslint/unbound-method -- captured only to be restored below, never called through `this` */
    const originalLog = Logger.prototype.log;
    const originalDebug = Logger.prototype.debug;
    const originalWarn = Logger.prototype.warn;
    const originalError = Logger.prototype.error;
    const originalVerbose = Logger.prototype.verbose;
    /* eslint-enable @typescript-eslint/unbound-method */
    function capture(this: Logger, message?: unknown, ...rest: unknown[]): void {
      calls.push([message, ...rest]);
    }
    Logger.prototype.log = capture;
    Logger.prototype.debug = capture;
    Logger.prototype.warn = capture;
    Logger.prototype.error = capture;
    Logger.prototype.verbose = capture;

    try {
      const email = freshEmail();
      await registerOk(email, "the-original-password-for-log-absence");
      const credential = await credentials.findByKindAndIdentifier(PASSWORD_CREDENTIAL_KIND, email);
      const userId = credential?.userId ?? "";

      // issue
      const requested = await auth.requestPasswordReset(email, new Date());
      expect(requested.isOk()).toBe(true);
      const realToken = devTokenAccess.peekToken("password_reset", userId, Date.now()) ?? "";
      expect(realToken.length).toBeGreaterThan(0);

      // wrong-verify: a tampered presentation of the same real token.
      const tampered = realToken.slice(0, -1) + (realToken.endsWith("A") ? "B" : "A");
      const wrongVerify = await auth.confirmPasswordReset(tampered, "irrelevant", new Date());
      expect(wrongVerify.isErr() && wrongVerify.error.type).toBe("token_invalid");

      // right-verify: the identical real token.
      const confirmed = await auth.confirmPasswordReset(
        realToken,
        "a-completely-different-password",
        new Date(),
      );
      expect(confirmed.isOk()).toBe(true);

      // replay: the SAME real token, presented again after consumption.
      const replay = await auth.confirmPasswordReset(
        realToken,
        "yet-another-password-again",
        new Date(),
      );
      expect(replay.isErr() && replay.error.type).toBe("token_invalid");

      // The behavioural proof: whatever was actually written, captured
      // for real, does not contain the token — not "we removed the line".
      const captured = JSON.stringify(calls);
      expect(captured).not.toContain(realToken);
      // The dev seam's own audit trail records THAT it was read, never
      // the value read.
      expect(JSON.stringify(devTokenAccess.devAccessLog)).not.toContain(realToken);
    } finally {
      for (const spy of consoleSpies) spy.mockRestore();
      Logger.prototype.log = originalLog;
      Logger.prototype.debug = originalDebug;
      Logger.prototype.warn = originalWarn;
      Logger.prototype.error = originalError;
      Logger.prototype.verbose = originalVerbose;
    }
  });

  it("no logger call in auth.service.ts interpolates the raw token variable — structural, not behavioural", () => {
    // Belt-and-suspenders alongside the spy test above, mirroring the
    // determinism proof YT-0536 uses for `Math.random`: read the actual
    // source rather than trusting that no code path prints a credential.
    // `token` (and `rawToken`, `sessionToken` — every parameter this file
    // ever names that way) must never appear inside a template literal
    // passed to a logger call. This is deliberately narrower than "the
    // word 'token' near a logger call" — `this.logger.warn(\`password
    // reset token refused: ${consumed.refusal}\`)` is fine, since
    // `consumed.refusal` is a fixed enum, not the credential — and is
    // exactly the pattern the original defect had: a logger call whose
    // template string interpolates a variable that IS the raw secret.
    const path = fileURLToPath(new URL("./auth.service.ts", import.meta.url));
    const source = readFileSync(path, "utf8");
    const loggerCallLines = source
      .split("\n")
      .filter((line) => /\blogger\.(log|debug|warn|error|verbose)\(/.test(line));
    expect(loggerCallLines.length).toBeGreaterThan(0);
    for (const line of loggerCallLines) {
      expect(line).not.toMatch(/\$\{(raw)?[a-zA-Z]*[tT]oken\}/);
    }
  });
});

describe("1.3.c: the emails registration sends, and what is logged when one fails", () => {
  const WEB_CONFIG = {
    ...CONFIG,
    webOrigin: "https://staging.example.test",
  } as AppConfig;

  function authWith(driver: EmailDriver): AuthService {
    return new AuthService(
      WEB_CONFIG,
      db,
      credentials,
      verificationTokens,
      profiles,
      sessionIssuer,
      sessionService,
      throttle,
      devTokenAccess,
      driver,
      secondFactor,
      godConsents,
    );
  }

  /** A driver that records every message and answers with `answer`. */
  function recordingDriver(answer: EmailDriver["send"]): {
    driver: EmailDriver;
    sent: EmailMessage[];
  } {
    const sent: EmailMessage[] = [];
    return {
      sent,
      driver: {
        mode: "live",
        send: (message) => {
          sent.push(message);
          return answer(message);
        },
      },
    };
  }

  it("an adult registration sends the sign-up verification email, to the new account's address", async () => {
    const { driver, sent } = recordingDriver(() =>
      Promise.resolve(ok({ id: "m1", route: "live" })),
    );
    const email = freshEmail();
    const result = await authWith(driver).register(
      email,
      "the-original-password",
      ADULT_PROFILE,
      new Date(),
    );
    expect(result.isOk()).toBe(true);
    expect(sent.map((message) => [message.category, message.to])).toEqual([
      ["email_verification", email],
    ]);
    const message = sent[0];
    const token = String(message?.metadata?.["token"]);
    expect(message?.subject).toBe("Confirm your email for YourTal");
    expect(message?.body).toContain(
      `https://staging.example.test/verify?token=${encodeURIComponent(token)}`,
    );
    expect(message?.body.startsWith(`Hi ${ADULT_PROFILE.displayName},`)).toBe(true);
    expect(message?.body).toContain("expires in 24 hours");
  });

  it("a password reset request sends the reset link, with the account's name in the body only", async () => {
    const { driver, sent } = recordingDriver(() =>
      Promise.resolve(ok({ id: "m1", route: "live" })),
    );
    const email = freshEmail();
    const service = authWith(driver);
    const registered = await service.register(
      email,
      "the-original-password",
      ADULT_PROFILE,
      new Date(),
    );
    expect(registered.isOk()).toBe(true);
    sent.length = 0;

    const requested = await service.requestPasswordReset(email, new Date());
    expect(requested.isOk()).toBe(true);
    expect(sent.map((message) => [message.category, message.to])).toEqual([
      ["password_reset", email],
    ]);
    const message = sent[0];
    const token = String(message?.metadata?.["token"]);
    expect(message?.subject).toBe("Reset your YourTal password");
    expect(message?.body).toContain(
      `https://staging.example.test/reset?token=${encodeURIComponent(token)}`,
    );
    expect(message?.body.startsWith(`Hi ${ADULT_PROFILE.displayName},`)).toBe(true);
    expect(message?.body).toContain("expires in 1 hour");
  });

  it("a refused send is logged with its failure kind and the provider's reason, never the address", async () => {
    const email = freshEmail();
    const { driver } = recordingDriver(() =>
      Promise.resolve(
        err({
          kind: "declined" as const,
          boundary: "email",
          detail: "The email provider rejected the message (422 validation_error).",
          mayHaveSucceeded: false,
        }),
      ),
    );
    const errorLog = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    try {
      const result = await authWith(driver).register(
        email,
        "the-original-password",
        ADULT_PROFILE,
        new Date(),
      );
      // Best-effort: the account exists and the caller is signed in regardless.
      expect(result.isOk()).toBe(true);

      const lines = errorLog.mock.calls.map((call) => String(call[0]));
      const line = lines.find((l) => l.startsWith("email_verification email not sent"));
      expect(line).toContain("kind=declined");
      expect(line).toContain("mayHaveSucceeded=false");
      expect(line).toContain("422 validation_error");
      expect(lines.join(" | ")).not.toContain(email);
    } finally {
      errorLog.mockRestore();
    }
  });

  it("a driver that throws does not fail a registration that already committed, and is logged by name only", async () => {
    const email = freshEmail();
    const { driver } = recordingDriver(() =>
      Promise.reject(new TypeError(`connection refused for ${email}`)),
    );
    const errorLog = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    try {
      const result = await authWith(driver).register(
        email,
        "the-original-password",
        ADULT_PROFILE,
        new Date(),
      );
      expect(result.isOk()).toBe(true);
      const credential = await credentials.findByKindAndIdentifier(PASSWORD_CREDENTIAL_KIND, email);
      expect(credential).not.toBeNull();

      const lines = errorLog.mock.calls.map((call) => String(call[0]));
      expect(lines).toContain("email_verification email threw before it could be sent: TypeError");
      expect(lines.join(" | ")).not.toContain(email);
    } finally {
      errorLog.mockRestore();
    }
  });

  it("a successful send logs its route and id, so a live send can be matched to the provider's dashboard", async () => {
    const { driver } = recordingDriver(() =>
      Promise.resolve(ok({ id: "msg_abc123", route: "live" as const })),
    );
    const infoLog = vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
    try {
      const result = await authWith(driver).register(
        freshEmail(),
        "the-original-password",
        ADULT_PROFILE,
        new Date(),
      );
      expect(result.isOk()).toBe(true);
      const lines = infoLog.mock.calls.map((call) => String(call[0]));
      expect(lines).toContain("email_verification email accepted: route=live id=msg_abc123");
    } finally {
      infoLog.mockRestore();
    }
  });
});
