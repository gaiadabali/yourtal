import { z } from "zod";
import { assistantEnvShape } from "./assistant-config";
import { spambankEnvShape } from "./spambank-config";

/**
 * The one Zod-parsed config object (docs/13b section 7). Every field this
 * app reads from the environment is declared here, once, so a missing or
 * malformed variable fails fast at boot rather than as a runtime `undefined`
 * three layers deep in a use-case.
 *
 * `DATABASE_URL` is REQUIRED as of YT-0552, and that change is the ticket.
 *
 * It was optional, and `business.module.ts` wired in-memory repositories
 * when it was absent. The effect was that the API booted, seven controllers
 * responded, every test passed — and **nothing ever executed a line of SQL**.
 * Every Drizzle query and every schema constraint was typechecked and never
 * run: the green-but-empty shape in `docs/13c`, sitting under the whole
 * backend rather than under one gate.
 *
 * A fallback is the thing tests quietly select. Making the variable required
 * means a misconfigured deployment fails at boot instead of silently serving
 * an in-memory fake — the same rule the driver seam enforces for `live`
 * without a credential (YT-0535), and for the same reason: a silent fallback
 * is indistinguishable from working until it matters.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3001),
  /**
   * Signs per-session HLS URLs (2.1.c, 5.1.d). The default is local-only;
   * `loadAppConfig` refuses it on staging.
   */
  HLS_SIGNING_SECRET: z.string().min(32).default("local-only-hls-signing-secret-not-real"),
  // Loopback by default: on Helios nginx is the only way in (infra/PORTS.md).
  HOST: z.string().min(1).default("127.0.0.1"),

  /**
   * Cerbos sidecar, loopback only (docs/10, docs/15) — never a shared PDP.
   * `26592` matches `docker-compose.yml` and `.env.example`, not Cerbos's
   * own default port (`3592`) — those two used to disagree, which meant a
   * bare `pnpm dev`/`pnpm test` with no `.env` pointed at a port nothing
   * binds locally. Found while wiring YT-0527's live-PDP boot check, which
   * is what this ticket's drift test in `env.schema.test.ts` pins.
   */
  PDP_BASE_URL: z.url().default("http://127.0.0.1:26592"),
  PDP_TIMEOUT_MS: z.coerce.number().int().positive().default(500),

  /** Required. See the doc comment above for why this is not optional. */
  DATABASE_URL: z.url(),

  /**
   * Signs checkpoint tokens (YT-0121). Required, with no default, and the
   * absence of a default is the point.
   *
   * `DATABASE_URL`'s argument above is that a fallback is the thing tests
   * quietly select. For a signing key it is worse than that: a default
   * committed here is a key every reader of this repository holds, so every
   * environment that forgot to set one issues checkpoint tokens that anybody
   * can forge — and a forged checkpoint token is a claim to have been
   * present for a segment of video nobody watched.
   *
   * `.min(32)` because a short key is a guessable one, and a boot that
   * accepts `"secret"` has checked a box rather than a key.
   */
  CHECKPOINT_TOKEN_SECRET: z.string().min(32),

  /**
   * TASKS.md 8.3.c: seals a business's webhook signing secret so
   * `apps/worker`'s delivery job can recover and use it (a one-way hash
   * cannot sign anything — see `developers/crypto/webhook-secret.ts`).
   * Required, no default, same reasoning as `CHECKPOINT_TOKEN_SECRET`
   * immediately above.
   */
  WEBHOOK_SECRET_ENCRYPTION_KEY: z.string().min(32),

  /**
   * TASKS.md 8.4.d (F73, security): the shared HMAC key `POST /api/partners
   * /actions` verifies a partner's signature against — snap-app's, today,
   * the only partner. `platform.partner_credential` holds this var's NAME
   * (`secret_env_var`), never a value: HMAC verification needs the actual
   * key material to recompute a caller's MAC, so a database row can only
   * ever be as safe as "nobody who can read this repo's migrations can also
   * read it" — which used to be false (the value was a literal in a public,
   * unappealable migration). Required, no default, same reasoning as
   * `CHECKPOINT_TOKEN_SECRET` above: a value committed here is one every
   * reader of this public repo already holds.
   */
  SNAP_APP_PARTNER_SECRET: z.string().min(16),

  /**
   * Valkey (Redis-compatible), YT-0540 — server-side session lookup and the
   * login throttle counters (account and source, kept separately). Already
   * named in `.env.example`/`.env` ("sessions, rate limits, checkpoint
   * nonces, price locks, idempotency claims") and already running in
   * `docker-compose.yml` (`--save "" --appendonly no`); this is the first
   * consumer that actually connects.
   *
   * Given a DEFAULT, deliberately, unlike `DATABASE_URL` and
   * `CHECKPOINT_TOKEN_SECRET`: this is a loopback sidecar address, the same
   * shape as `PDP_BASE_URL` above, not a secret or a credential. There is no
   * password on the local Valkey instance to leak by defaulting this, and a
   * missing Valkey fails at the first real command (a `PING` on boot would
   * be the more thorough check, and is not this ticket's to add) rather
   * than by silently keeping a private in-process counter — the failure
   * mode a per-process fallback would produce is wrong answers, not a
   * refusal to boot, which is worse.
   */
  REDIS_URL: z.url().default("redis://127.0.0.1:26379"),

  /**
   * Separates rate-limit counters that share one Valkey database. Test runs
   * set it to their own test database name (`with-test-db.mjs`), so one
   * run's route-wide counts never refuse the next.
   */
  RATE_LIMIT_NAMESPACE: z.string().default(""),

  /**
   * TASKS.md 1.2.d. `fake` runs `FakeLedgerClient`/`FakeVoucherClient`
   * against `platform.{ledger,voucher}_fake_*` — real semantics, no network
   * call. `live` calls the real services over HTTP, signed with
   * `LEDGER_SERVICE_SECRET`. Defaults to `fake`; 4.9.e is what refuses
   * `fake` once `APP_ENV=staging`.
   */
  LEDGER_MODE: z.enum(["fake", "live"]).default("fake"),
  /** Only read when `LEDGER_MODE=live`. Loopback service name, never a public URL. */
  LEDGER_BASE_URL: z.url().default("http://127.0.0.1:26910"),
  /**
   * The HMAC secret api and worker sign ledger calls with
   * (services/ledger/internal/serviceauth, 4.1.a). At least 32 bytes, the
   * ledger's own minimum. The default is the local stack's, never a real one.
   */
  LEDGER_SERVICE_SECRET: z.string().min(32).default("local-only-ledger-service-secret-not-real"),
  /**
   * Signs completed reward sessions (4.4.c): the ledger pays a campaign reward
   * only on a completion it verifies with the same secret. At least 32 bytes.
   */
  REWARD_ATTESTATION_SECRET: z
    .string()
    .min(32)
    .default("local-only-reward-attestation-secret-not-real"),
  /** Only read when `LEDGER_MODE=live` (`VoucherInternalClient` shares the same switch). */
  VOUCHER_BASE_URL: z.url().default("http://voucher:8080"),
  /**
   * The HMAC secret api and worker sign voucher-internal calls with
   * (services/voucher/internal/serviceauth, 4.5). At least 32 bytes, the
   * voucher service's own minimum. The default is the local stack's, never a
   * real one.
   */
  VOUCHER_SERVICE_SECRET: z.string().min(32).default("local-only-voucher-service-secret-not-real"),

  /**
   * The deployment environment, distinct from `NODE_ENV` (the JS runtime
   * mode) — `apps/web/features/shell/app-env.ts` already reads the same
   * variable this way for the staging banner (3.1.f) and `2.3.a`'s boot
   * checks. 1.6.b's `/api/dev/inbox` reads it too: enabled for `dev` and
   * `staging`, refused in `production` — a reviewer's own inbox is not a
   * page a real deployment serves.
   */
  APP_ENV: z.enum(["dev", "staging", "production"]).default("dev"),

  /**
   * Opens `/api/dev/*`: every request there must carry it as `x-qa-key`.
   * Unset, every `/api/dev/*` route answers 404, and production always does
   * (`dev-qa-key.ts`). `loadAppConfig` refuses the local-only value outside dev.
   */
  STAGING_QA_KEY: z.string().min(32).optional(),

  /**
   * 1.5.e / F12 "Sessions". `SessionService` used to hard-code these
   * (`SESSION_ABSOLUTE_TTL_MS`, `SESSION_IDLE_TTL_MS`) — 30 days for BOTH,
   * which is F12's ABSOLUTE number doing duty as the idle one too, an order
   * of magnitude tighter than F12 actually specifies for a consumer's
   * sliding window (docs/audit/2026-09-25/api-backend.md section 8: "harsh
   * for a consumer PWA"). Config, not a constant, so the founder's own
   * staff console (9.5) can retune it later without a code change — same
   * reasoning as every other F12 number.
   */
  SESSION_CONSUMER_IDLE_TTL_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(30 * 24 * 60 * 60 * 1000),
  SESSION_CONSUMER_ABSOLUTE_TTL_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(90 * 24 * 60 * 60 * 1000),
  /**
   * F12: a staff session is 12h, full stop — not "sliding": `SessionService`
   * applies this only to the ABSOLUTE ceiling at issuance, which is enough
   * on its own, because 12h is already far tighter than
   * `SESSION_CONSUMER_IDLE_TTL_MS` — the shared idle check a staff session
   * is also subject to never gets the chance to be the binding constraint.
   * Adding a second, separately-configured staff idle window would be a
   * number that can never matter, not a real knob.
   */
  SESSION_STAFF_ABSOLUTE_TTL_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(12 * 60 * 60 * 1000),

  /**
   * Local object storage (YT-0521, shared with `packages/media`'s HLS
   * origin). TASKS.md 7.1.b: the business module's own presigned-PUT KYB
   * upload reads these too, rather than a private copy, so both consumers
   * of the one RustFS instance agree on where it is. Defaults match
   * `.env.example` and `packages/media/src/hls-origin.ts`'s own fallbacks —
   * a loopback dev sidecar and its well-known local-only credential, not a
   * production secret, so defaulting it here carries the same reasoning
   * `REDIS_URL` above documents (nothing to leak by making it convenient).
   */
  S3_ENDPOINT: z.url().default("http://127.0.0.1:26900"),
  S3_ACCESS_KEY: z.string().min(1).default("yourtal"),
  S3_SECRET_KEY: z.string().min(1).default("yourtal_local_only"),
  S3_BUCKET: z.string().min(1).default("yourtal-media"),

  /**
   * The public web origin the account emails' links point at
   * (`${PUBLIC_WEB_ORIGIN}/verify?token=...`). No static default here — the
   * right default depends on `APP_ENV`, which `loadAppConfig` reads
   * alongside this one, so the fallback lives there (staging's own `.env`
   * on Helios is written once and will not get a new line for this, per the
   * coordinator's note: the default has to be right with no env change).
   */
  PUBLIC_WEB_ORIGIN: z.url().optional(),

  /**
   * Passkeys (WebAuthn). The relying party id is the domain a passkey is
   * bound to, and the origin is the page the browser runs the ceremony on.
   * Unset, both follow the web origin (`PUBLIC_WEB_ORIGIN` or its per-
   * `APP_ENV` default), so staging is `yourtal.gaiada.com` with no new line.
   * `WEBAUTHN_ORIGIN` takes a comma-separated list for a dev box with
   * several web ports.
   */
  WEBAUTHN_RP_ID: z.string().min(1).optional(),
  WEBAUTHN_ORIGIN: z.string().min(1).optional(),
  /**
   * Seals each account's authenticator-app seed (AES-256-GCM, the same scheme
   * as `WEBHOOK_SECRET_ENCRYPTION_KEY`): a seed has to be recoverable to check
   * a code. Unset, dev uses a local-only default and every other environment
   * runs with authenticator apps off (passkeys still work); the local-only
   * value outside dev refuses to boot. See `loadAppConfig`.
   */
  TOTP_SECRET_ENCRYPTION_KEY: z.string().min(32).optional(),

  /**
   * 5.1.e / F106: every payment is simulated. With this on, the API mounts its
   * own Stripe-speaking simulation at `/api/paysim` (packages/paysim) and the
   * real Stripe driver runs against it; going live later is a key and an
   * address. `true`/`false` only, so a typo cannot mean
   * on. Boot refuses it on APP_ENV=production.
   */
  PAYSIM_ENABLED: z.enum(["true", "false"]).default("false"),
  /**
   * docs/16 X5: the simulated cash ledger for reward baskets. Book entries only;
   * no payment rail exists. Off by default; boot refuses it on APP_ENV=production.
   */
  REWARD_CASH_SIM_ENABLED: z.enum(["true", "false"]).default("false"),
  /**
   * WP1-T4 (OD-3): a member adding demo cash with no payment step. Off by default: it creates
   * cash out of nothing, and a real version would be a member buying stored value (docs/24 AU-2).
   */
  REWARD_CASH_TOPUP_ENABLED: z.enum(["true", "false"]).default("false"),
  /**
   * WP3: how members receive freebies, gifts and prizes (counter, post, email). Off by default;
   * handover methods are stored either way, and Studio shows the pickers only when this is on.
   */
  REWARD_HANDOVERS: z.enum(["true", "false"]).default("false"),
  /**
   * WP4: the avatar's inbox for texts and post (`/api/me/avatar/inbox`), the staff tool that
   * writes demo items, and parcel items for postal handovers. Off by default.
   */
  AVATAR_INBOX: z.enum(["true", "false"]).default("false"),
  /**
   * WP4-T6 (OD-11): businesses send transactional messages to an avatar (email to its Spambank
   * mailbox, text and post into the inbox). Off by default; it also needs AVATAR_INBOX for the
   * member to read text and post.
   */
  AVATAR_MESSAGES: z.enum(["true", "false"]).default("false"),
  /**
   * WP2 (AA4, OD-6): partner outlets run for real on the book. On: Studio manages outlets, the
   * campaign budget pays the "up to $2" uplift (the campaign ending soonest first), and outlet
   * settlements are closed and paid through the disbursement driver. Off (default): the member and
   * counter routes behave as before, and Studio shows nothing. Demo cash still needs
   * REWARD_CASH_SIM_ENABLED.
   */
  PARTNER_OUTLETS: z.enum(["true", "false"]).default("false"),
  /** WP2-T6 (OD-7): swaps of a prize, instant gift or freebie between two members. Off by default. */
  TRADE_SWAP: z.enum(["true", "false"]).default("false"),
  /**
   * WP3-T7 (OD-8): who credits a business's loyalty points. `record_only` (default) records a
   * reference and nothing else. `simulated` also keeps a demo balance per avatar-held account in
   * `reward.*`, under a member number we issue. Boot refuses `simulated` on APP_ENV=production.
   */
  LOYALTY_PARTNER_DRIVER: z.enum(["record_only", "simulated"]).default("record_only"),
  /**
   * WP5-T5: the "channels in this plan" split on a campaign's report (code redemptions per batch
   * channel, TV and radio apart). Off by default: the report then carries no breakdown.
   */
  CHANNEL_BREAKDOWN: z.enum(["true", "false"]).default("false"),
  /**
   * WP1-T5/T6 (OD-4): how a demo cash-out settles. `book` (default) marks it paid after the
   * holdback, a book entry only. `payout` sends it through the payout-accounts driver (paysim on
   * staging) to the member's own payout account, AU only. Boot refuses `payout` in production.
   */
  REWARD_CASH_OUT_RAIL: z.enum(["book", "payout"]).default("book"),
  /**
   * WP1-T9 (OD-5): the wallet terms gate cash-out, outlet spends and priced trades. The text is the
   * legal team's, so it is off by default and nothing is gated. Switching it on needs a version;
   * boot refuses PUBLISHED=true without one.
   */
  WALLET_TERMS_PUBLISHED: z.enum(["true", "false"]).default("false"),
  WALLET_TERMS_VERSION: z.string().min(1).max(40).optional(),
  /**
   * docs/16 AC2: whether the under-age sweep erases legacy under-18 accounts. Off by default:
   * they stay suspended and signed out, and nothing is erased until an operator sets `on`.
   */
  UNDER_AGE_SWEEP: z.enum(["on", "off"]).default("off"),
  /**
   * docs/16 AB: run competitions without a permit, labelled as a staging simulation. Off by
   * default; boot refuses it on APP_ENV=production, where only admin-permitted ones run.
   */
  COMPETITIONS_STAGING_MODE: z.enum(["true", "false"]).default("false"),
  /**
   * WP5-T3 (OD-9): GOD's own draw, one per state, staff-run, members entered on their first
   * rewarded completion in a draw's period. Off by default. Allowed in production, where the
   * permit gate still applies: without GOD's permits no draw can be made there.
   * GOD_DRAW_BUSINESS_ID names the house business account (made through normal onboarding);
   * boot refuses GOD_DRAW=true without it.
   */
  GOD_DRAW: z.enum(["true", "false"]).default("false"),
  GOD_DRAW_BUSINESS_ID: z.uuid().optional(),
  /**
   * Browser-facing base of the simulation's pages (a Checkout session `url` is
   * `<this>/checkout/<id>`). Unset: this API's own loopback address, see
   * `loadAppConfig`; staging sets its public https origin.
   */
  PAYSIM_PUBLIC_URL: z.url().optional(),
  /** Where the simulation POSTs its events. Unset: this API's own Stripe webhook route. */
  PAYSIM_WEBHOOK_URL: z.url().optional(),
  /** The merchant name on the simulated pages. */
  PAYSIM_ACCOUNT_NAME: z.string().min(1).default("YourTal"),
  /**
   * The one key the simulation accepts and the one the Stripe driver sends.
   * Dev defaults are public on purpose: they only ever open the simulation.
   */
  STRIPE_SECRET_KEY: z.string().min(8).default("sk_test_paysim_dev"),
  /** What the simulation signs webhooks with and the receiver verifies against. */
  STRIPE_WEBHOOK_SECRET: z.string().min(8).default("whsec_paysim_dev"),
  /** The Stripe API origin the driver calls; staging points it at `/api/paysim`. */
  STRIPE_API_BASE: z.url().default("https://api.stripe.com"),

  /**
   * Group 3.9 (docs/26): the OpenID Connect provider at `/oidc`. Off by
   * default so the code can reach staging before the keys are on Helios.
   */
  OIDC_ENABLED: z.enum(["true", "false"]).default("false"),
  /** Unset: per `APP_ENV`, see `loadAppConfig`. */
  OIDC_ISSUER: z.url().optional(),
  /** The signing JWKS; `cookie-keys.json` sits beside it (docs/26 §1.8). Dev makes throwaway keys when absent. */
  OIDC_JWKS_PATH: z.string().min(1).default("/opt/yourtal/secrets/oidc/jwks.json"),
  /** Each client's public JWKS or secret, one file per client id (docs/26 §1.9). */
  OIDC_CLIENT_KEYS_DIR: z.string().min(1).default("/opt/yourtal/secrets/oidc/clients"),
  /** F125: the company named on each app's consent screen. Brand names until the legal names arrive. */
  OIDC_OPERATOR_SNAPAPP: z.string().min(1).max(120).default("SnapApps"),
  OIDC_OPERATOR_FTR: z.string().min(1).max(120).default("Free Tax Returns"),
  OIDC_OPERATOR_GOD: z.string().min(1).max(120).default("Global Omni Data"),

  /**
   * Who issues an avatar's phone number and P.O. Box. `off` (no vendor contracted yet): the slots
   * stay empty. `simulated`: demo values that reach nobody, for demos and staging; refused in
   * production by the avatar module.
   */
  // Unset: simulated outside production, off in production (docs/16 AA8).
  AVATAR_CONTACTS_DRIVER: z.enum(["off", "simulated"]).optional(),

  /** Spambank (spambank/BUILD.md §5.8): its own file, `spambank-config.ts`. */
  ...spambankEnvShape,

  /** YORTI, the website assistant (docs/32): its own file, `assistant-config.ts`. Never fails the boot. */
  ...assistantEnvShape,
});

export type Env = z.infer<typeof envSchema>;
