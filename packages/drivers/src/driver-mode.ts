import { type Result, err, ok } from "neverthrow";
import { BOUNDARIES, BOUNDARY_NAMES, type BoundaryName } from "./boundary";
import { isAllowListEmpty, parseEmailAllowList } from "./boundaries/email-allowlist";

/**
 * Choosing which implementation of a boundary runs. YT-0535.
 *
 * ## `simulated` is the default, everywhere
 *
 * Including CI and a fresh clone. The alternative — requiring every
 * developer to opt into simulation — means a missing variable silently
 * reaches for a vendor, and the first person to notice is whoever gets the
 * bill or the rate limit.
 *
 * ## Choosing `live` without its credential fails at boot
 *
 * Never falls back. This is the rule the whole module exists for, and the
 * reason is asymmetric: a fallback that logs a warning behaves *correctly in
 * every test* and wrongly exactly once, in production, where a payment flow
 * would settle nothing and report success. There is no observation that
 * distinguishes "simulator, because we meant to" from "simulator, because a
 * variable was misspelled" — so the code must refuse to be in that state
 * rather than report it.
 *
 * An unknown value is an error too, for the same reason: `PAYMENTS_DRIVER=Live`
 * or `=production` must not quietly mean `simulated`.
 *
 * ## Every boundary is checked at once
 *
 * `assertDriversConfigured` reports every misconfigured boundary together
 * rather than throwing on the first. Fixing a deployment one boot failure at
 * a time, each revealing the next, is a slow way to learn you were missing
 * four variables.
 */

export const DRIVER_MODES = ["simulated", "live"] as const;
export type DriverMode = (typeof DRIVER_MODES)[number];

export const DEFAULT_DRIVER_MODE: DriverMode = "simulated";

export type DriverConfigProblem =
  | {
      readonly kind: "unknown_mode";
      readonly boundary: BoundaryName;
      readonly variable: string;
      readonly value: string;
    }
  | {
      readonly kind: "missing_credentials";
      readonly boundary: BoundaryName;
      readonly variable: string;
      readonly missing: readonly string[];
    };

export type Environment = Readonly<Record<string, string | undefined>>;

function present(env: Environment, name: string): boolean {
  const value = env[name];
  return value !== undefined && value.trim() !== "";
}

function isDriverMode(value: string): value is DriverMode {
  return DRIVER_MODES.some((mode) => mode === value);
}

/** The mode for one boundary, or why the configuration is unusable. */
export function resolveDriverMode(
  boundary: BoundaryName,
  env: Environment,
): Result<DriverMode, DriverConfigProblem> {
  const definition = BOUNDARIES[boundary];
  const raw = env[definition.modeEnvVar];

  if (raw === undefined || raw.trim() === "") {
    return ok(DEFAULT_DRIVER_MODE);
  }

  const value = raw.trim();
  if (!isDriverMode(value)) {
    return err({
      kind: "unknown_mode",
      boundary,
      variable: definition.modeEnvVar,
      value,
    });
  }

  if (value === "simulated") {
    return ok("simulated");
  }

  const missing: string[] = definition.liveCredentialEnvVars.filter((name) => !present(env, name));
  const anyOf = definition.liveCredentialAnyOf;
  if (anyOf !== undefined && !anyOf.some((name) => present(env, name))) {
    missing.push(anyOf.join(" or "));
  }
  if (missing.length > 0) {
    return err({
      kind: "missing_credentials",
      boundary,
      variable: definition.modeEnvVar,
      missing,
    });
  }

  return ok("live");
}

export function describeProblem(problem: DriverConfigProblem): string {
  const definition = BOUNDARIES[problem.boundary];
  if (problem.kind === "unknown_mode") {
    return (
      `${problem.variable}="${problem.value}" is not a driver mode. ` +
      `Use "simulated" or "live". It is NOT defaulted, because a typo that silently ` +
      `means "simulated" is indistinguishable from choosing it.`
    );
  }
  return (
    `${problem.variable}="live" was requested for the ${problem.boundary} boundary ` +
    `(${definition.purpose}) but these are unset: ${problem.missing.join(", ")}. ` +
    `Refusing to fall back to the simulator: a silent fallback in production is ` +
    `indistinguishable from working. Live vendor: ${definition.liveVendor}`
  );
}

/**
 * 2.3.b — staging refuses ANY live driver, even one whose credentials are
 * fully present, with three narrow exceptions. Payments and disbursement may run
 * the real Stripe driver against the payment simulation, so only with a
 * test-mode key (`sk_test_`), never a live one (F106). Email may be live
 * behind a non-empty `EMAIL_LIVE_ALLOWLIST` (F115). App events may be live
 * (docs/26 §2.4, docs/29 §5): the sender posts only to the receivers in
 * `event-receivers.ts`, our own sister apps, never an address from the database. Spambank may be live
 * (spambank/BUILD.md C2): staging's testers use real mailboxes on our own Stalwart, and the driver only
 * ever calls the address in `SPAMBANK_STALWART_URL`. The YORTI website assistant may be live (owner D1,
 * 2026-12-09): it sends anonymous website questions and public facts, never member data. `assertDriversConfigured`
 * alone would let a correctly configured live boundary through in every
 * environment, staging included; this is the additional, staging-only rule.
 * Not folded into `resolveDriverMode`/`assertDriversConfigured` because those
 * two answer "is this configuration usable at all", the same question in every
 * environment — this answers a different one, "does this environment's
 * *posture* allow it", which only staging asks.
 *
 * `LEDGER_MODE` (1.2.d) is a separate switch and deliberately NOT part of
 * this check: staging runs `LEDGER_MODE=live` against the real Go ledger
 * (TASKS.md 2.3.b), and 4.9.e is what will someday refuse `LEDGER_MODE=fake`
 * on staging — the opposite direction from this rule.
 */
/** Boundaries whose live driver is Stripe, allowed live on staging with a test-mode key (F106). */
export const STRIPE_BOUNDARIES: readonly BoundaryName[] = ["payments", "disbursement"];

export class StagingDriverModeError extends Error {
  readonly boundaries: readonly BoundaryName[];

  constructor(boundaries: readonly BoundaryName[]) {
    const reason = (boundary: BoundaryName) =>
      STRIPE_BOUNDARIES.includes(boundary)
        ? "STRIPE_SECRET_KEY is not a sk_test_ key"
        : boundary === "email"
          ? "EMAIL_LIVE_ALLOWLIST is empty"
          : "no staging exception";
    // app_events, spambank and yorti_assistant are always exempt on staging, so they never reach this message.
    super(
      `APP_ENV=staging requires every external driver to be simulated, but ` +
        `${boundaries.length === 1 ? "this one is" : "these are"} live: ` +
        boundaries
          .map(
            (boundary) =>
              `${boundary} (${BOUNDARIES[boundary].modeEnvVar}=live; ${reason(boundary)})`,
          )
          .join(", ") +
        `. Staging holds demo data only (red line 11) — a live driver here would reach a ` +
        `real vendor with simulated money. Set ${boundaries.map((boundary) => BOUNDARIES[boundary].modeEnvVar).join("/")} to "simulated". ` +
        `The only exceptions: PAYMENTS_DRIVER and DISBURSEMENT_DRIVER with a test-mode STRIPE_SECRET_KEY (the payment ` +
        `simulation's, or Stripe test mode; F106), email when EMAIL_LIVE_ALLOWLIST is a non-empty list (F115), ` +
        `APP_EVENTS_DRIVER (docs/29 §5), SPAMBANK_DRIVER (spambank/BUILD.md C2), and YT_ASSISTANT_DRIVER (the ` +
        `anonymous website assistant, docs/32, owner D1).`,
    );
    this.name = "StagingDriverModeError";
    this.boundaries = boundaries;
  }
}

function isStripeTestKey(env: Environment): boolean {
  return env.STRIPE_SECRET_KEY?.trim().startsWith("sk_test_") ?? false;
}

/** F115: email is allowed live on staging only behind a non-empty allow-list. */
function isEmailAllowedLiveOnStaging(env: Environment): boolean {
  return !isAllowListEmpty(parseEmailAllowList(env.EMAIL_LIVE_ALLOWLIST));
}

export function assertStagingDriversSimulated(
  appEnv: string,
  modes: Record<BoundaryName, DriverMode>,
  env: Environment = {},
): void {
  if (appEnv !== "staging") return;
  const testKey = isStripeTestKey(env);
  const emailAllowed = isEmailAllowedLiveOnStaging(env);
  const exempt = (boundary: BoundaryName) =>
    (testKey && STRIPE_BOUNDARIES.includes(boundary)) ||
    (boundary === "email" && emailAllowed) ||
    boundary === "app_events" ||
    boundary === "spambank" ||
    boundary === "yorti_assistant";
  const refused = BOUNDARY_NAMES.filter(
    (boundary) => modes[boundary] === "live" && !exempt(boundary),
  );
  if (refused.length > 0) {
    throw new StagingDriverModeError(refused);
  }
}

/**
 * docs/29 §4.2: dev's and CI's receivers are real endpoints (staging SnapApp, production FTR), so
 * app events are live only where APP_ENV says staging or production.
 */
export class AppEventsLiveError extends Error {
  constructor(appEnv: string) {
    super(
      `APP_ENV="${appEnv.slice(0, 40)}" refuses APP_EVENTS_DRIVER=live: its receivers are real apps. ` +
        `Only staging and production send app events; set APP_EVENTS_DRIVER="simulated".`,
    );
    this.name = "AppEventsLiveError";
  }
}

export function assertAppEventsLiveOnlyDeployed(
  appEnv: string,
  modes: Record<BoundaryName, DriverMode>,
): void {
  if (modes.app_events === "live" && appEnv !== "staging" && appEnv !== "production") {
    throw new AppEventsLiveError(appEnv);
  }
}

/** Production's Stripe address is Stripe's: the payment simulation is never production's processor (F106). */
export class ProductionStripeAddressError extends Error {
  constructor(value: string) {
    super(
      `APP_ENV=production refuses STRIPE_API_BASE="${value.slice(0, 200)}": it must be https://api.stripe.com. ` +
        `The payment simulation, or any other address, never takes production money.`,
    );
    this.name = "ProductionStripeAddressError";
  }
}

export function assertProductionStripeAddress(appEnv: string, env: Environment): void {
  if (appEnv !== "production") return;
  const raw = env.STRIPE_API_BASE?.trim();
  if (raw === undefined || raw === "") return; // the default is api.stripe.com
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ProductionStripeAddressError(raw);
  }
  // `host` keeps a non-default port, so https://api.stripe.com:8443 is refused too.
  if (url.protocol !== "https:" || url.host !== "api.stripe.com") {
    throw new ProductionStripeAddressError(raw);
  }
}

/** Thrown at boot. Carries every problem, not just the first one found. */
export class DriverConfigurationError extends Error {
  readonly problems: readonly DriverConfigProblem[];

  constructor(problems: readonly DriverConfigProblem[]) {
    super(
      `${String(problems.length)} external boundar${problems.length === 1 ? "y is" : "ies are"} ` +
        `misconfigured:\n` +
        problems.map((problem) => `  - ${describeProblem(problem)}`).join("\n"),
    );
    this.name = "DriverConfigurationError";
    this.problems = problems;
  }
}

/**
 * The boot check. Returns the mode for every boundary, or throws with all of
 * them listed.
 *
 * Throws rather than returning a `Result` on purpose, unlike everything else
 * here: a `Result` can be ignored, and the one failure mode this module
 * exists to prevent is a misconfiguration that gets past startup. The
 * per-boundary function returns a `Result` so it stays testable.
 */
export function assertDriversConfigured(env: Environment): Record<BoundaryName, DriverMode> {
  const resolved = BOUNDARY_NAMES.map(
    (boundary) => [boundary, resolveDriverMode(boundary, env)] as const,
  );

  const problems = resolved.flatMap(([, result]) => (result.isErr() ? [result.error] : []));
  if (problems.length > 0) {
    throw new DriverConfigurationError(problems);
  }

  const modeOf = (boundary: BoundaryName): DriverMode => {
    const found = resolved.find(([name]) => name === boundary)?.[1];
    // Unreachable: every boundary resolved, or we threw above. Written as a
    // throw rather than a `?? DEFAULT` so that a future bug here surfaces
    // instead of silently choosing the simulator — which is the one wrong
    // answer this whole module exists to prevent.
    if (found === undefined || found.isErr()) {
      throw new Error(`Driver mode for ${boundary} was not resolved`);
    }
    return found.value;
  };

  // Spelled out rather than reduced into an `as`-cast accumulator: the
  // compiler then enforces that a new boundary is handled here, instead of a
  // cast promising a completeness nobody checked.
  return {
    payments: modeOf("payments"),
    disbursement: modeOf("disbursement"),
    bot_check: modeOf("bot_check"),
    otp: modeOf("otp"),
    messaging: modeOf("messaging"),
    digital_goods: modeOf("digital_goods"),
    receipt_ingest: modeOf("receipt_ingest"),
    moderation: modeOf("moderation"),
    device_reputation: modeOf("device_reputation"),
    email: modeOf("email"),
    push: modeOf("push"),
    webhook: modeOf("webhook"),
    app_events: modeOf("app_events"),
    spambank: modeOf("spambank"),
    yorti_assistant: modeOf("yorti_assistant"),
  };
}

/**
 * The single call `main.ts` makes at boot (2.3.b): every ordinary
 * misconfiguration first (`assertDriversConfigured`, in every environment),
 * then staging's stricter "must actually be simulated" rule on top, app
 * events refused live outside staging and production, and production's "Stripe means api.stripe.com" rule. Kept as
 * one function so a caller cannot wire the first check and forget the
 * second (with `env`, so the F115 email allow-list exception can be
 * evaluated) — the same reasoning `assertDriversConfigured` itself gives for
 * checking every boundary in one pass rather than one call site at a time.
 */
export function assertDriversConfiguredForBoot(
  env: Environment,
  appEnv: string,
): Record<BoundaryName, DriverMode> {
  const modes = assertDriversConfigured(env);
  assertStagingDriversSimulated(appEnv, modes, env);
  assertAppEventsLiveOnlyDeployed(appEnv, modes);
  assertProductionStripeAddress(appEnv, env);
  return modes;
}
