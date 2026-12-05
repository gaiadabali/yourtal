import { createHash, randomUUID } from "node:crypto";
import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { err, ok } from "neverthrow";
import type { Result } from "neverthrow";
import { ageYearsFrom } from "@yourtal/jurisdiction/age";
import {
  meetsMinimumAge,
  meetsMinimumAgeWithParentalConsent,
} from "@yourtal/jurisdiction/policy-query";
import type { EmailDriver, EmailSent } from "@yourtal/drivers/email";
import type { BoundaryFailure } from "@yourtal/drivers/fault-engine";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import { EMAIL_DRIVER } from "../../shared/drivers/email-driver.module";
import { AUTH_DB } from "./persistence/auth-db.token";
import { USER_PROFILE_REPOSITORY } from "../identity/persistence/user-profile.repository";
import type { UserProfileRepository } from "../identity/persistence/user-profile.repository";
import { GUARDIAN_CONSENT_REPOSITORY } from "../identity/persistence/guardian-consent.repository";
import type { GuardianConsentRepository } from "../identity/persistence/guardian-consent.repository";
import { GOD_CONSENT_REPOSITORY } from "../identity/persistence/god-consent.repository";
import type { GodConsentRepository } from "../identity/persistence/god-consent.repository";
import { AvatarService } from "../avatar/avatar.service";
import { accountEmailContent, describeTtl } from "./account-email";
import { guardianConsentEmailContent } from "./guardian-consent-email";
import { hashPassword, verifyPassword } from "./crypto/password-hash";
import { hashOpaqueToken, issueOpaqueToken } from "./crypto/opaque-token";
import { DevTokenAccess } from "./dev-token-access";
import { normalizeEmail } from "./email";
import { isPasswordlessDemoEmail } from "./passwordless-demo";
import {
  CREDENTIAL_REPOSITORY,
  PASSWORD_CREDENTIAL_KIND,
} from "./persistence/credential.repository";
import type { CredentialRepository } from "./persistence/credential.repository";
import { VERIFICATION_TOKEN_REPOSITORY } from "./persistence/verification-token.repository";
import type { VerificationTokenRepository } from "./persistence/verification-token.repository";
import { SessionService } from "./session/session.service";
import { SessionIssuer } from "./session/session-issuer";
import { PASSWORD_AMR, isDemoSession } from "./session/amr";
import { SecondFactorGate } from "./factors/second-factor-gate";
import type { PasswordSignIn } from "./factors/second-factor-gate";
import {
  ACCOUNT_THROTTLE_LIMITS,
  SOURCE_THROTTLE_LIMITS,
  ThrottleService,
} from "./throttle/throttle.service";
import type {
  ChangePasswordError,
  ConfirmEmailVerificationError,
  ConfirmPasswordResetError,
  EmailAlreadyRegisteredError,
  LoginError,
  LogoutError,
  RegisterError,
  RequestEmailVerificationError,
  RequestPasswordResetError,
} from "./auth.errors";

/** What `POST /api/auth/register` (1.4.c) takes beyond email and password. */
export interface RegisterProfile {
  readonly region: "AU" | "ID";
  readonly locale: "en-AU" | "id-ID";
  readonly displayName: string;
  /** `YYYY-MM-DD`. */
  readonly dateOfBirth: string;
  readonly timezone: string;
  readonly guardianEmail?: string;
  /**
   * god/TASKS.md 9.1.b: the GOD Group Privacy Notice tick box. Required for an
   * adult; a teen's own tick is not consent (their guardian decides), so it is
   * ignored for them.
   */
  readonly acceptGodNotice?: boolean;
}

/**
 * A fixed, precomputed Argon2id hash of a value that is not, and will
 * never be, anyone's password. Verified against on a login attempt for an
 * email with NO credential row, so that "no such account" and "wrong
 * password" cost the same wall-clock time — an Argon2id verify against a
 * missing row would otherwise return in microseconds while a real mismatch
 * takes the KDF's full cost, and that timing gap is itself an enumeration
 * oracle even though the *response* is already identical
 * (`InvalidCredentialsError` has one case, not two). Computed once, ahead
 * of time, rather than at each cold path: hashing it per-request would
 * defeat the point by adding a SECOND KDF call to the branch that is
 * already the cheap one.
 */
const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$cqXfEYHu4vkW5EqeruruJg$rEdcH3NnTDRCLe8JgjzOoh1sEUBduP5wqVLbutFbdB0";

/** 1 hour — short, because a reset link is meant to be used immediately. */
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

/** 24 hours — long, because an inbox is not always checked right away. */
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger("AuthService");

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AUTH_DB) private readonly db: AppDb,
    @Inject(CREDENTIAL_REPOSITORY) private readonly credentials: CredentialRepository,
    @Inject(VERIFICATION_TOKEN_REPOSITORY)
    private readonly verificationTokens: VerificationTokenRepository,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
    private readonly sessionIssuer: SessionIssuer,
    @Inject(GUARDIAN_CONSENT_REPOSITORY)
    private readonly guardianConsents: GuardianConsentRepository,
    private readonly sessions: SessionService,
    private readonly throttle: ThrottleService,
    private readonly devTokenAccess: DevTokenAccess,
    @Inject(EMAIL_DRIVER) private readonly email: EmailDriver,
    private readonly secondFactor: SecondFactorGate,
    @Inject(GOD_CONSENT_REPOSITORY) private readonly godConsents: GodConsentRepository,
    // The avatar is made with the account. Optional so unit tests without it still build.
    @Optional() private readonly avatars?: AvatarService,
  ) {}

  /**
   * 1.4.b/1.4.c's age policy, applied before anything is written. Three
   * outcomes, checked in order from most to least restrictive:
   *
   *   1. Under 13, in EITHER region, regardless of `TEEN_ACCOUNTS`: refused,
   *      with no age disclosed anywhere in the response — `too_young`
   *      carries no fields for `to-http-exception.ts` to expose.
   *   2. `TEEN_ACCOUNTS` off (the default everywhere except staging, F4):
   *      the jurisdiction's ordinary adult minimum applies, full stop.
   *   3. `TEEN_ACCOUNTS` on and the caller is 13-17: allowed, but only with
   *      a `guardianEmail` — the account is created `pending` consent
   *      (`identity.user_profile.parent_consent_status`).
   *
   * A profile is created for every outcome that returns `ok` here, never
   * for `too_young`: the caller's date of birth is used to compute this
   * decision and then discarded, exactly as 1.4.b asks — there is no path
   * from here into `identity.user_profile` for an under-13 date of birth.
   */
  async register(
    email: string,
    password: string,
    profile: RegisterProfile,
    now: Date,
  ): Promise<Result<{ userId: string; token: string }, RegisterError>> {
    const identifier = normalizeEmail(email);
    const ageYears = ageYearsFrom(profile.dateOfBirth, now);

    if (!meetsMinimumAgeWithParentalConsent(profile.region, ageYears).allowed) {
      // Below even the WITH-CONSENT floor (13) in every region today — see
      // packages/jurisdiction/src/policy-data.ts. Refused before the adult
      // check below runs, so the response never distinguishes "under 13"
      // from "under 18 with the flag off" by timing or by branch.
      return err({ type: "too_young" });
    }

    const isAdult = meetsMinimumAge(profile.region, ageYears).allowed;
    // 9.1.b: a new adult account cannot be finished without accepting the
    // GOD Group Privacy Notice. Checked before anything is written.
    if (isAdult && profile.acceptGodNotice !== true) {
      return err({ type: "god_notice_required" });
    }
    if (!isAdult) {
      if (!this.config.teenAccounts) {
        return err({ type: "below_minimum_age" });
      }
      if (profile.guardianEmail === undefined) {
        return err({ type: "guardian_email_required" });
      }
      // 12.4.b (#5): a teen cannot be their own guardian. Both sides are
      // already lower-cased/trimmed by `registerSchema`'s own `.toLowerCase()`
      // pipe, but `normalizeEmail` is applied again here rather than trusted
      // — the same defence-in-depth every other identifier comparison in
      // this service gives its own input, not a rule this check invents.
      if (normalizeEmail(profile.guardianEmail) === identifier) {
        return err({ type: "guardian_email_same_as_own" });
      }
    }

    return this.guarded(async () => {
      // Opaque, minted here — never derived from `identifier` — see the
      // migration header for why `user_id` cannot be the email itself.
      const userId = randomUUID();
      const secretHash = await hashPassword(password);

      // 12.1.a: minted BEFORE the transaction opens, so the raw token
      // (never stored — only its hash goes into the row below) is still in
      // scope to email AFTER the transaction commits. `null` for an adult
      // account — nothing to consent to, nothing to email.
      const guardianConsentToken = isAdult ? null : issueOpaqueToken();

      // 2.5/F31: one Postgres transaction, opened here (docs/13b §7 —
      // "opened in the use-case") on THIS module's own pool (`AUTH_DB`).
      // `identity.credential` and `identity.user_profile` are two DIFFERENT
      // modules' tables, but the same PHYSICAL database (`AUTH_DB` and
      // `IDENTITY_DB` are both `createAppDb(config.databaseUrl)` — see
      // auth.module.ts's header), so a transaction opened on either pool can
      // write both, as long as it goes through the OTHER module's own
      // repository interface rather than its raw table — which is exactly
      // what `UserProfileRepository.create`'s own `tx` parameter is for.
      // Before this, a failure writing the profile after the credential had
      // already committed left a credential with no profile — a real,
      // known gap (F31). Now either both rows commit or neither does: a
      // thrown error rolls the whole transaction back, `credentials.create`'s
      // own conflict-check included, so the SAME email can register again
      // right away rather than being permanently stuck behind a half-made
      // account.
      const outcome = await this.db.transaction(async (tx) => {
        const created = await this.credentials.create(
          { userId, kind: PASSWORD_CREDENTIAL_KIND, identifier, secretHash },
          tx,
        );
        if (!created) return "conflict" as const;

        // 12.4.b (#4): `identity.user_profile.guardian_email` is gone (the
        // teen's guardian email lives ONLY in `identity.guardian_consent`
        // now, below) -- `NewUserProfile` no longer has the field at all.
        await this.profiles.create(
          {
            userId,
            region: profile.region,
            displayLocale: profile.locale,
            displayName: profile.displayName,
            dateOfBirth: profile.dateOfBirth,
            timezone: profile.timezone,
            parentConsentStatus: isAdult ? "not_required" : "pending",
          },
          tx,
        );

        // 12.1.a: the consent row lands in the SAME transaction as the
        // profile it gates — a crash between the two would otherwise leave
        // a pending teen account with no token anyone could ever use to
        // approve it. `guardianEmail` is guaranteed non-undefined here: the
        // `!isAdult` branch above already refused `guardian_email_required`
        // otherwise.
        if (guardianConsentToken !== null) {
          await this.guardianConsents.create(
            {
              userId,
              tokenHash: guardianConsentToken.hash,
              guardianEmail: profile.guardianEmail as string,
              region: profile.region,
            },
            tx,
          );
        }

        // 9.1.b: the adult's acceptance lands with the account, or neither
        // does. A teen has none yet: their guardian decides on approval.
        if (isAdult) {
          await this.godConsents.append(
            {
              userId,
              region: profile.region,
              decision: "accepted",
              method: "registration",
              track: "adult",
            },
            now,
            tx,
          );
        }
        return "created" as const;
      });

      if (outcome === "conflict") {
        const conflict: EmailAlreadyRegisteredError = { type: "email_already_registered" };
        return err(conflict);
      }

      const token = await this.sessionIssuer.issue(userId, now, PASSWORD_AMR);

      // Best effort: the account has committed, and a first read of the avatar makes it anyway.
      await this.makeAvatar(userId, profile.region, isAdult);

      // Best-effort, same reasoning `deliver()`'s own comment gives: the
      // account and its consent row already committed above, so a delivery
      // outage here should not retroactively fail a registration that
      // already succeeded.
      if (guardianConsentToken !== null) {
        await this.bestEffort("guardian_consent", () =>
          this.sendGuardianConsentEmail(
            profile.locale,
            profile.displayName,
            profile.guardianEmail as string,
            profile.region,
            guardianConsentToken.token,
          ),
        );
      }

      // 1.3.c: the sign-up verification email goes out with the account. Until
      // now it only went out when a client called `email/verify/request`, and
      // the web never does, so nobody who signed up on the site was sent one.
      await this.bestEffort("email_verification", () => this.issueEmailVerification(userId, now));

      return ok({ userId, token });
    });
  }

  /**
   * Throttled on account (by a hash of the normalised email — never the
   * plaintext address, so a Valkey `KEYS`/`SCAN` by an operator does not
   * turn into an email list) AND source (the caller's IP) independently.
   * Either being over its limit refuses the attempt before Argon2id is
   * ever invoked — see `ThrottleService.peek`'s own doc comment for why
   * checking first matters.
   */
  async login(
    email: string,
    password: string,
    sourceIp: string,
    now: Date,
  ): Promise<Result<PasswordSignIn, LoginError>> {
    const identifier = normalizeEmail(email);
    // Throttled on the ATTEMPTED identifier, not on `user_id` — a login
    // attempt for an email with no credential row still has to be rate
    // limited, and `user_id` does not exist yet (or ever, for a guess) to
    // key on.
    const accountKey = hashForThrottleKey(identifier);

    const [accountVerdict, sourceVerdict] = await Promise.all([
      this.throttle.peek("account", accountKey, ACCOUNT_THROTTLE_LIMITS),
      this.throttle.peek("source", sourceIp, SOURCE_THROTTLE_LIMITS),
    ]);
    const blocked = [accountVerdict, sourceVerdict].find((v) => v.blocked);
    if (blocked?.blocked === true) {
      return err({ type: "throttled", retryAfterSeconds: blocked.retryAfterSeconds ?? 900 });
    }

    return this.guarded(async () => {
      // The one indirection opacity costs: look up by (kind, identifier) to
      // learn `user_id`, THEN verify the hash — see the migration header.
      const credential = await this.credentials.findByKindAndIdentifier(
        PASSWORD_CREDENTIAL_KIND,
        identifier,
      );

      // Constant-shape check even when there is nothing to check against —
      // see `DUMMY_PASSWORD_HASH`'s own doc comment.
      const valid = await verifyPassword(credential?.secretHash ?? DUMMY_PASSWORD_HASH, password);

      if (credential === null || !valid) {
        await Promise.all([
          this.throttle.recordFailure("account", accountKey, ACCOUNT_THROTTLE_LIMITS),
          this.throttle.recordFailure("source", sourceIp, SOURCE_THROTTLE_LIMITS),
        ]);
        return err({ type: "invalid_credentials" });
      }

      // A genuine success clears the ACCOUNT counter only — never the
      // source counter. See `ThrottleService.reset`'s own doc comment.
      await this.throttle.reset("account", accountKey);
      // With an authenticator app switched on, the password alone mints no
      // session: the caller gets a short-lived pending token to answer with a code.
      return ok(await this.secondFactor.afterPassword(credential.userId, now));
    });
  }

  /** Idempotent: logging out twice, or logging out a token that was never
   * valid, both report success — there is nothing a caller could do wrong
   * here that is worth surfacing as an error. */
  async logout(token: string, now: Date): Promise<Result<void, LogoutError>> {
    return this.guarded(async () => {
      await this.sessions.revoke(token, now);
      return ok(undefined);
    });
  }

  /**
   * Rotation on privilege change: every OTHER session for this user is
   * revoked as part of the same operation, and the caller is handed a
   * fresh one — see `SessionService.revokeAllForUser`'s own doc comment
   * for why the caller's current session is not special-cased out of that.
   */
  async changePassword(
    sessionToken: string,
    currentPassword: string,
    newPassword: string,
    now: Date,
  ): Promise<Result<{ token: string }, ChangePasswordError>> {
    const validation = await this.sessions.validateWithSignIn(sessionToken, now);
    if (!validation.valid) {
      return err({ type: "session_invalid" });
    }
    const { userId, amr, authTime } = validation;
    if (isDemoSession(amr)) return err({ type: "demo_session" });

    return this.guarded(async () => {
      const credential = await this.credentials.findByUserAndKind(userId, PASSWORD_CREDENTIAL_KIND);
      // Defensive: a session cannot exist today for a user with no
      // password credential, because sessions are only ever minted after a
      // password authenticates (register/login/reset). Treated as a
      // credential mismatch rather than a crash if that ever stops being
      // true.
      const valid =
        credential !== null && (await verifyPassword(credential.secretHash, currentPassword));
      if (!valid) {
        return err({ type: "invalid_credentials" });
      }

      const newHash = await hashPassword(newPassword);
      await this.credentials.updateSecret(userId, PASSWORD_CREDENTIAL_KIND, newHash);
      await this.sessions.revokeAllForUser(userId, now);
      // The replacement keeps how and when the caller signed in: a password
      // change proves the password again, not a second factor, and is not a
      // fresh sign-in for the checks that need one.
      const token = await this.sessionIssuer.issue(userId, now, amr, authTime);
      return ok({ token });
    });
  }

  /**
   * ALWAYS reports success, whether or not the email is registered — the
   * one operation in this module with no branch a caller can observe. A
   * response that differed for "no such account" would make this endpoint
   * an email-enumeration oracle, exactly the failure YT-0033's own AC names
   * for the phone-OTP flow this one precedes.
   */
  async requestPasswordReset(
    email: string,
    now: Date,
  ): Promise<Result<void, RequestPasswordResetError>> {
    const identifier = normalizeEmail(email);
    // Staging test kit: a shared password-less demo account is never reset, or
    // anyone could turn a demo session into a password one through the inbox.
    if (this.config.appEnv === "staging" && isPasswordlessDemoEmail(identifier)) {
      return ok(undefined);
    }
    return this.guarded(async () => {
      const credential = await this.credentials.findByKindAndIdentifier(
        PASSWORD_CREDENTIAL_KIND,
        identifier,
      );
      if (credential !== null) {
        const { token, hash } = issueOpaqueToken();
        await this.verificationTokens.create({
          id: hash,
          userId: credential.userId,
          purpose: "password_reset",
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
        });
        await this.deliver("password_reset", credential.userId, token);
      }
      return ok(undefined);
    });
  }

  /** Also rotates every session, and hands back a fresh one — a password
   * reset is exactly as privilege-relevant as a password change. */
  async confirmPasswordReset(
    rawToken: string,
    newPassword: string,
    now: Date,
  ): Promise<Result<PasswordSignIn, ConfirmPasswordResetError>> {
    const consumed = await this.verificationTokens.consume(
      hashOpaqueToken(rawToken),
      "password_reset",
      now,
    );
    if (!consumed.consumed) {
      this.logger.warn(`password reset token refused: ${consumed.refusal}`);
      return err({ type: "token_invalid" });
    }
    const { userId } = consumed;

    return this.guarded(async () => {
      const newHash = await hashPassword(newPassword);
      await this.credentials.updateSecret(userId, PASSWORD_CREDENTIAL_KIND, newHash);
      await this.sessions.revokeAllForUser(userId, now);
      // An emailed link plus a new password is still one factor: an account
      // with an authenticator app still has to give a code.
      return ok(await this.secondFactor.afterPasswordReset(userId, now));
    });
  }

  async requestEmailVerification(
    sessionToken: string,
    now: Date,
  ): Promise<Result<void, RequestEmailVerificationError>> {
    const validation = await this.sessions.validateAndTouch(sessionToken, now);
    if (!validation.valid) {
      return err({ type: "session_invalid" });
    }
    const { userId } = validation;

    return this.guarded(async () => {
      await this.issueEmailVerification(userId, now);
      return ok(undefined);
    });
  }

  /** Mints an email-verification token for `userId` and sends it. Shared by registration and `requestEmailVerification`. */
  private async issueEmailVerification(userId: string, now: Date): Promise<void> {
    const { token, hash } = issueOpaqueToken();
    await this.verificationTokens.create({
      id: hash,
      userId,
      purpose: "email_verification",
      expiresAt: new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS),
    });
    await this.deliver("email_verification", userId, token);
  }

  /**
   * 1.4.e: this now actually stores something. Before this, consuming the
   * token proved a point in time — whoever presented it controlled the
   * inbox — and then threw the fact away, because no column on any of the
   * four tables in this module ever recorded it. `identity.credential
   * .verified_at` is that column, set on the `password` credential rather
   * than on `identity.user_profile`: verification is a fact about ONE
   * credential (a future phone_otp or OIDC kind, YT-0541, would carry its
   * own), not about the account as a whole.
   */
  async confirmEmailVerification(
    rawToken: string,
    now: Date,
  ): Promise<Result<void, ConfirmEmailVerificationError>> {
    const consumed = await this.verificationTokens.consume(
      hashOpaqueToken(rawToken),
      "email_verification",
      now,
    );
    if (!consumed.consumed) {
      this.logger.warn(`email verification token refused: ${consumed.refusal}`);
      return err({ type: "token_invalid" });
    }
    return this.guarded(async () => {
      await this.credentials.markVerified(consumed.userId, PASSWORD_CREDENTIAL_KIND, now);
      return ok(undefined);
    });
  }

  /**
   * 1.6.a: the rest of it. `YT-0538`'s own AC for its simulators — *"never
   * printed into ordinary logs"* — still holds: `token` reaches
   * `devTokenAccess.record` and the simulated `EmailDriver`, never
   * `this.logger`. The driver is what makes the token visible to a human at
   * all now — `/api/dev/inbox` (1.6.b) reads the same `platform.sim_outbox`
   * row this writes — `devTokenAccess` remains for tests, which read the
   * real token back directly rather than parsing an inbox.
   *
   * Best-effort: a failed send does not fail the request that triggered it.
   * The token was already recorded (`devTokenAccess`) and consumable before
   * this runs, so a delivery-channel outage should not retroactively make
   * "request a reset" report failure for something that already succeeded.
   */
  private async deliver(
    purpose: "password_reset" | "email_verification",
    userId: string,
    token: string,
  ): Promise<void> {
    // `userId` is already opaque (a minted UUID, not the email) — no
    // hashing needed here the way `hashForThrottleKey` needs it for the
    // ATTEMPTED identifier in `login`/throttle keys. Logged at both levels
    // — neither one gets the token; only that issuance happened.
    this.logger.log(`${purpose} token issued for ${userId}`);
    this.logger.debug(`${purpose} token issued for ${userId}`);
    this.devTokenAccess.record(purpose, userId, token);

    const [credential, profile] = await Promise.all([
      this.credentials.findByUserAndKind(userId, PASSWORD_CREDENTIAL_KIND),
      this.profiles.findByUserId(userId),
    ]);
    // Should not happen for a token just minted for this exact user — both
    // rows are created at registration and neither is deleted before this
    // runs. Skip the send rather than throw: the token is already usable
    // via `devTokenAccess` regardless.
    if (credential === null || profile === null) return;

    const { subject, body } = accountEmailContent(purpose, {
      displayName: profile.displayName,
      webOrigin: this.config.webOrigin,
      token,
      expiresIn: describeTtl(
        purpose === "email_verification" ? EMAIL_VERIFICATION_TTL_MS : PASSWORD_RESET_TTL_MS,
      ),
    });

    const sent = await this.email.send({
      // The token hash, not the token — a resend of the SAME token (there
      // is never one; each call mints a fresh one) would upsert onto the
      // same outbox row rather than duplicate it, the same shape
      // `PostgresSimOutboxStore`'s own header documents for `idempotencyKey`.
      idempotencyKey: hashOpaqueToken(token),
      to: credential.identifier,
      region: profile.region,
      category: purpose,
      subject,
      body,
      metadata: { token },
    });
    this.logSend(purpose, sent);
  }

  /**
   * One log line per send, for every email this service sends. A failure is
   * logged at `error` (stderr, so it also lands in pm2's error log) with the
   * failure kind, whether the provider may have sent it anyway, and the
   * driver's own `detail` (HTTP status and provider error name, never the
   * address, subject, body or token: `email-resend.ts` guarantees that). A
   * success logs the message id and whether it went `live` or to the
   * `simulated` outbox, so "was it sent?" can be answered from the logs and
   * matched against the provider's dashboard. Never the recipient.
   */
  private logSend(category: string, sent: Result<EmailSent, BoundaryFailure>): void {
    if (sent.isErr()) {
      const { kind, mayHaveSucceeded, detail } = sent.error;
      this.logger.error(
        `${category} email not sent: kind=${kind} mayHaveSucceeded=${String(mayHaveSucceeded)} detail="${detail}"`,
      );
      return;
    }
    this.logger.log(
      `${category} email accepted: route=${sent.value.route ?? "unknown"} id=${sent.value.id}`,
    );
  }

  private async makeAvatar(userId: string, region: "AU" | "ID", adult: boolean): Promise<void> {
    if (this.avatars === undefined) return;
    try {
      await this.avatars.ensure({ userId, region, adult, onHold: false });
    } catch (cause) {
      const name = cause instanceof Error ? cause.name : "unknown";
      this.logger.error(`avatar could not be made at registration: ${name}`);
    }
  }

  /**
   * Runs a send that must never fail the request that triggered it (the
   * account already committed). A rejection (a `pg` error from the simulated
   * outbox, say) is logged by name only: the message of a driver error can
   * carry an address.
   */
  private async bestEffort(category: string, send: () => Promise<void>): Promise<void> {
    try {
      await send();
    } catch (cause) {
      const name = cause instanceof Error ? cause.name : "unknown";
      this.logger.error(`${category} email threw before it could be sent: ${name}`);
    }
  }

  /**
   * 12.1.a: the registration-time guardian invite. Idempotent by
   * construction the same way `deliver()`'s own idempotencyKey is — a
   * fresh registration mints exactly one token, so this runs at most once
   * per account; a resend flow is not built here (`identity.guardian_consent`
   * only ever gets one row per teen).
   */
  private async sendGuardianConsentEmail(
    locale: "en-AU" | "id-ID",
    displayName: string,
    guardianEmail: string,
    region: "AU" | "ID",
    token: string,
  ): Promise<void> {
    const { subject, body } = guardianConsentEmailContent(locale, displayName, {
      webOrigin: this.config.webOrigin,
      token,
      region,
    });

    const sent = await this.email.send({
      // The token hash, not the token — same convention `deliver()`'s own
      // idempotencyKey comment documents: a resend of the SAME token (there
      // is never one; each registration mints a fresh one) upserts onto the
      // same outbox row rather than duplicating it.
      idempotencyKey: hashOpaqueToken(token),
      to: guardianEmail,
      region,
      category: "guardian_consent",
      subject,
      body,
      metadata: { token },
    });
    this.logSend("guardian_consent", sent);
  }

  /** One place every method wraps an unexpected store failure. */
  private async guarded<T, E extends { type: string }>(
    body: () => Promise<Result<T, E>>,
  ): Promise<Result<T, E | { type: "persistence_failed"; cause: string }>> {
    try {
      return await body();
    } catch (cause) {
      return err({ type: "persistence_failed", cause: String(cause) });
    }
  }
}

/**
 * Never the plaintext email as a Valkey key — an operator listing throttle
 * keys should not get a mailing list for free. Takes the normalised
 * identifier being attempted (not `user_id`, which is opaque and may not
 * even exist yet for a guessed email) — throttling has to key on what a
 * caller presents, not on an account record that might not be there.
 */
function hashForThrottleKey(identifier: string): string {
  return createHash("sha256").update(identifier, "utf8").digest("hex");
}
