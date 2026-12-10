import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { objectShapeKeys } from "../openapi/build-document";
import { campaignSchema } from "../campaign/campaign";
import { listingSchema } from "../listing/listing";
import { merchantLocationSchema } from "../listing/merchant-location";
import { voucherSchema } from "../voucher/voucher";
import { campaignTermsSchema } from "../campaign/campaign-terms";
import { campaignRewardConfigSchema } from "../campaign/campaign-reward-config";
import { watchSessionSchema } from "../watch/watch-session";
import { businessSchema } from "../business/business";
import { businessMemberSchema } from "../business/business-member";
import { billingContactSchema } from "../business/billing-contact";
import { kybDocumentSchema } from "../business/kyb-document";
import { userProfileSchema } from "../identity/user-profile";
import { counterDeviceSchema } from "../device/counter-device";
import {
  merchantDeveloperCredentialSchema,
  webhookSubscriptionSchema,
} from "../merchant/merchant-developer-credential";
import { mediaAssetSchema } from "../studio/media";

/**
 * The contracts ↔ migrations drift gate.
 *
 * ## Why it lives in `packages/contracts` and not in `packages/db`
 *
 * A contract landing without its migration has now cost two streams their
 * verification. YT-0502 added `locations` to `listingSchema`; the table did
 * not follow, and `packages/db` silently dropped from 23 tests to 10. The
 * same shape hit `apps/web` when a contract landed ahead of it.
 *
 * Both times the schema change was *fine in the package that made it* and
 * broke somewhere else, hours later, in someone else's feature. So the check
 * belongs here: this suite runs in the package where the change is made, and
 * fails in the same command that made it. `packages/db` already depends on
 * `@yourtal/contracts`, so putting it there would reproduce exactly the
 * delay it exists to remove. Reading the sibling package's `.sql` files from
 * disk creates no package dependency — the same trick `openapi.test.ts` uses
 * to compare against a checked-in document.
 *
 * ## It replays the migrations rather than reading the final CREATE TABLE
 *
 * `store.listings` is declared with `district text NOT NULL` in migration
 * 0004 and loses it to `DROP COLUMN` in 0009. A gate that read only
 * `CREATE TABLE` would insist on a column that has not existed for two
 * migrations, and one that read only the live database would need Postgres —
 * which would put it back in the slow, far-away place. So `ADD COLUMN` and
 * `DROP COLUMN` are applied in filename order, which is the order Atlas
 * applies them in.
 *
 * ## Every exception is written down with a reason
 *
 * A field with no column, or a column with no field, is often correct — a
 * relation lives in a join table, a denormalised object is stored by its id.
 * What is never correct is *nobody noticing*. So both directions are checked
 * and each exemption needs a sentence, in the same spirit as
 * `openapi.test.ts`'s `NOT_PUBLISHED`.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, "../../../db/migrations");

/** Column names per `schema.table`, after replaying every migration. */
function replayMigrations(): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();

  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const sql = stripComments(readFileSync(path.join(migrationsDir, file), "utf8"));

    for (const match of sql.matchAll(/CREATE TABLE\s+([\w.]+)\s*\(/gi)) {
      const name = match[1];
      const open = match.index + match[0].length - 1;
      if (name === undefined) continue;
      tables.set(name.toLowerCase(), new Set(columnsInBody(balancedBody(sql, open))));
    }

    for (const match of sql.matchAll(/ALTER TABLE\s+([\w.]+)([\s\S]*?);/gi)) {
      const name = match[1]?.toLowerCase();
      const body = match[2];
      if (name === undefined || body === undefined) continue;
      const columns = tables.get(name);
      if (columns === undefined) continue;

      for (const added of body.matchAll(/ADD COLUMN\s+(?:IF NOT EXISTS\s+)?(\w+)/gi)) {
        if (added[1] !== undefined) columns.add(added[1].toLowerCase());
      }
      for (const dropped of body.matchAll(/DROP COLUMN\s+(?:IF EXISTS\s+)?(\w+)/gi)) {
        if (dropped[1] !== undefined) columns.delete(dropped[1].toLowerCase());
      }
      // RENAME COLUMN, added by YT-0513 — and its absence was a hole in this
      // gate rather than an omission in its scope.
      //
      // A rename is the one schema change that leaves the column COUNT
      // unchanged, so every "does each field have a column" assertion below
      // still had the same number of things to compare and simply compared
      // the wrong ones. Replaying only ADD and DROP meant a migration that
      // renamed `face_value_idr` to `face_value_minor` was invisible here:
      // the gate went on asserting against a name the database no longer
      // had, and would have reported drift against the CONTRACT for
      // correctly following the migration.
      //
      // Postgres takes one rename per ALTER statement, so this does not
      // need to handle a list.
      for (const renamed of body.matchAll(
        /RENAME COLUMN\s+(?:IF EXISTS\s+)?(\w+)\s+TO\s+(\w+)/gi,
      )) {
        const from = renamed[1]?.toLowerCase();
        const to = renamed[2]?.toLowerCase();
        if (from === undefined || to === undefined) continue;
        columns.delete(from);
        columns.add(to);
      }
    }
  }

  return tables;
}

function stripComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, "");
}

/** The text between a `(` and its matching `)`. */
function balancedBody(sql: string, openIndex: number): string {
  let depth = 0;
  for (let index = openIndex; index < sql.length; index += 1) {
    const character = sql[index];
    if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0) return sql.slice(openIndex + 1, index);
    }
  }
  throw new Error("Unbalanced parentheses in a migration's CREATE TABLE");
}

/** Table-level constraints are not columns, however they are written. */
const NOT_A_COLUMN = new Set([
  "constraint",
  "primary",
  "unique",
  "foreign",
  "check",
  "exclude",
  "like",
]);

function columnsInBody(body: string): string[] {
  const columns: string[] = [];
  let depth = 0;
  let current = "";

  const flush = (): void => {
    const first = current.trim().split(/\s+/)[0]?.toLowerCase();
    if (first !== undefined && first.length > 0 && !NOT_A_COLUMN.has(first)) {
      columns.push(first);
    }
    current = "";
  };

  for (const character of body) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      flush();
      continue;
    }
    current += character;
  }
  flush();
  return columns;
}

function snakeCase(field: string): string {
  return field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

interface Mapping {
  readonly name: string;
  readonly schema: unknown;
  readonly table: string;
  /** Contract fields with no column of their own, and why that is correct. */
  readonly fieldsWithNoColumn: Readonly<Record<string, string>>;
  /**
   * Contract fields that SHOULD have storage and do not.
   *
   * Kept separate from `fieldsWithNoColumn` on purpose. Both let the gate go
   * green, but one says "this is by design" and the other says "this is a
   * known gap with a ticket", and collapsing them into one list is how the
   * second quietly becomes the first. The list is asserted below, so adding
   * a gap is a deliberate edit to this file rather than a passing build.
   */
  readonly fieldsAwaitingStorage: Readonly<Record<string, string>>;
  /** Columns no contract field produces, and why. */
  readonly columnsWithNoField: Readonly<Record<string, string>>;
}

const MAPPINGS: readonly Mapping[] = [
  {
    name: "listingSchema",
    schema: listingSchema,
    table: "store.listings",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {
      locations:
        "A relation, not a column. Stored as store.merchant_location rows joined through store.listing_location (YT-0502), so that a voucher's branch can be constrained to one its listing actually offers.",
    },
    columnsWithNoField: {
      legacy_audience:
        "Owner 2026-12-08 (20261208100000): the audience a row had before YourTal went 18+ only, set once by the migration for the rows it relabelled. Audit-only: no contract carries it and no code reads it.",
      lifecycle_state:
        "MERCHANT-side visibility (pending_review/active/rejected/paused/retired), added by the store module's listing-management migration (20260920040000, extended by 9.2.a's 20260929070000). Deliberately separate from the customer-facing `status` enum, the same split campaignSchema's lifecycle_state/status makes: a customer never sees a listing that is not active at all, so pausing (or a pending/rejected review) removes it from the browse/offer-detail query rather than adding a value to the public enum.",
      rejection_reason:
        "TASKS.md 9.2.a, same shape campaignSchema's own rejection_reason above has: console-only, null unless a moderator rejected the listing. A customer is never shown why a listing they cannot see was refused.",

      created_at:
        "13.12.b: the store's `newest` sort key (20260930030429). Ordering input only; no client reads it.",
      min_price_points:
        "2.8.g (20261111090000): a staff-set points price. Checkout and every listing read charge max(it, the ledger's quote), so it reaches clients only through `priceInPoints`; set by a two-person staff proposal, never by a brand.",
      redeem_partner_id:
        "2.8 (20261022090000): binds a listing to a partner app so only that partner's linked account may redeem its vouchers. A server-side redemption rule, null for ordinary listings, with no client-facing field until the later 2.8 tickets decide how a bound listing is shown.",
    },
  },
  {
    name: "voucherSchema",
    schema: voucherSchema,
    table: "voucher.vouchers",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {
      location:
        "Denormalised by id. The voucher carries the whole merchantLocation object so it stays honourable offline (docs/17 §3), but the table stores location_id and relies on the composite foreign key to store.listing_location.",
      status:
        "DERIVED, deliberately (YT-0142). The wallet-facing status comes from `state` plus `void_reason` through `publicVoucherStatusOf`. Storing both would be two copies of one fact — the same call YT-0101 made for campaigns — and the stored copy is the one that goes stale.",
      code: "NEVER stored in plaintext (docs/15 rule 7). voucher.code_custody holds a SHA-256 for lookup and an envelope-encrypted copy for display, in a table `yourtal_app` cannot read at all. A voucher is a bearer instrument, so a readable code column means one leaked credential is the whole float; encrypting the column in place would not work either, because `WHERE code = $1` against ciphertext needs deterministic encryption.",
    },
    columnsWithNoField: {
      location_id: "Holds the `location` field's id. See the note on that field.",
      state:
        "The INTERNAL lifecycle — minted, allocated and held have no public form, and `voucherSchema.status` is derived from this. See `voucher-lifecycle.ts`.",
      void_reason:
        "Why a voucher was voided, and an input to the derivation rather than a footnote on it: voided-by-transfer became somebody else's and its value still exists, voided-for-fraud did not, and a wallet must say which.",
      batch_id:
        "The issuance batch (YT-0141), which carries the funding record and the two-person approval. Not on the contract because a holder has no business knowing which batch minted their voucher.",
      version:
        "Optimistic concurrency on state transitions (YT-0142). A storage concern with no meaning to any consumer of the contract.",
      region:
        "4.5.e: denormalised from the listing at mint time, the same way merchant_name and title already are. Enforced through currency (AU/ID never share a currency), not surfaced as its own field on a public voucher.",
      saga_id:
        "4.5.a's reservation: the burn saga that reserved (and, once activated, once owned) this voucher. Storage for `reserve`/`release`/`activate` to find their voucher again — not a holder-facing fact.",
      reserved_until:
        "4.5.a's reservation TTL. Internal bookkeeping for the saga path; a holder never sees an unactivated reservation at all.",
      head_anchored_version:
        "4.6.h: the last chain seq the voucher service anchored in the ledger's daily proof. A watermark for that loop, not a holder-facing fact.",
    },
  },
  {
    name: "campaignSchema",
    schema: campaignSchema,
    table: "campaign.campaigns",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {
      chapters:
        "A relation, not a column. campaign.chapter, keyed (campaign_id, ordinal), with no end_seconds because a chapter's end IS the next one's start (YT-0101/YT-0548).",
      videoSource:
        "A relation, not a column. campaign.video_source stores `kind` plus per-kind fields behind a CHECK, so the discriminated union stays additive rather than becoming a jsonb convention.",
      status:
        "DERIVED, deliberately. The viewer-facing status comes from `lifecycle_state` through `publicStatusOf` (YT-0101). Storing both would be two copies of one fact, and the copy is what goes stale.",

      tags: "13.11 (F84): stored in declared_interests (below), the column the feed already matched on.",
      format:
        "docs/16 Y (20261205090000): stored as ad_format (below). Absent means video, the value of every row from before ad formats.",
      rewardCash:
        "docs/16 AC: read from reward.campaign_basket's cash pool when the campaign is served, not a campaign column.",
    },
    columnsWithNoField: {
      legacy_audience:
        "Owner 2026-12-08 (20261208100000): the audience a row had before YourTal went 18+ only, set once by the migration for the rows it relabelled. Audit-only: no contract carries it and no code reads it.",
      ad_format: "docs/16 Y (20261205090000): published as the optional `format` field.",
      lifecycle_state:
        "The AUTHORING state, which no viewer-facing contract carries — draft, in_review and rejected have no public form. `campaignSchema.status` is derived from it.",
      rejection_reason:
        "Console-only, and null unless the campaign is rejected. A viewer is never shown why a campaign they cannot see was refused.",
      declared_interests:
        "TASKS.md 7.3/7.7 (20260927140000): the campaign's interest tags, published as `tags` since 13.11 (F84).",
      target_districts:
        "14.2 (20261020120826): the districts a campaign targets, an authoring input. The feed filters on it; a viewer never sees it, the same reasoning as declared_interests above.",
      poster_frame_seconds:
        "TASKS.md 7.3 (20260927140000, requested by C): an authoring input (which video second the poster is grabbed from), superseded for a viewer by the rendered posterUrl. Same reasoning as declared_interests above.",
      target_occupations:
        "Owner 2026-12-07 (20261207130000): hand-picked occupations, an authoring input the feed filters on. A viewer never sees it, the same reasoning as target_districts above.",
      target_spend_categories: "Same as target_occupations above (spending categories).",
      participation_channel:
        "Owner 2026-12-07 (20261207140000): the channel a campaign runs in. An off-line channel keeps the campaign out of the feed (a code opens it), so no viewer-facing contract carries it; Studio and reports read it.",
    },
  },
  {
    name: "campaignTermsSchema",
    schema: campaignTermsSchema,
    table: "campaign.terms_version",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {},
    columnsWithNoField: {},
  },
  {
    name: "campaignRewardConfigSchema",
    schema: campaignRewardConfigSchema,
    table: "campaign.reward_config",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {},
    columnsWithNoField: {},
  },
  {
    name: "watchSessionSchema",
    schema: watchSessionSchema,
    table: "watch.session",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {},
    columnsWithNoField: {
      answer_latencies_ms:
        "11.5.i: question-answer.repository.ts's own running latency copy for the timing-jitter check (campaign.question_response has no SELECT grant) -- internal evidence, never read back by any client. `timingSuspicious` (which this backs) is the field that is published.",
      delivery_gap_flagged_at:
        "11.5.f: set when the real DeliveryCoverageReader answers gap_detected at completion -- internal evidence for later fraud review, never a client-facing field. The verdict itself is returned inline as `complete`'s own `deliveryCoverage` (route-registry.b.ts), not mirrored on WatchSession.",
      retry_reserve_hold_id:
        "The live retry reserve hold (owner decision 2026-12-04): server-side bookkeeping for the next top-up, like holdId's own ledger reference -- never shown to a viewer.",
      uplift_bps:
        "Owner 2026-12-07 (20261207130000): the profile-level uplift frozen at session start, signed into the reward attestation. Server bookkeeping; the member sees their level on /api/me/profile.",
      channel:
        "Owner 2026-12-07 (20261207140000): the channel the session came from (online, or a redeemed code's channel). Read by reports, never by the player.",
    },
  },
  {
    name: "merchantLocationSchema",
    schema: merchantLocationSchema,
    table: "store.merchant_location",
    fieldsWithNoColumn: {},
    fieldsAwaitingStorage: {},
    columnsWithNoField: {
      created_at:
        "An audit timestamp with a database default. Deliberately not on the contract: nothing in the product reads it, and putting it on the schema would oblige every caller constructing a location to invent one.",
      merchant_id:
        "The owning merchant. Not on merchantLocationSchema because a location is always read through its listing, which already names the merchant; the column exists so a branch cannot be re-parented by editing a listing.",
    },
  },
  {
    // YT-0555: the business module had a live API surface and zero rows in
    // this table — the drift gate ran, and had nothing to say about it.
    name: "businessSchema",
    schema: businessSchema,
    table: "business.business_accounts",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {},
    columnsWithNoField: {
      created_at:
        "An audit timestamp with a database default, the same convention as merchantLocationSchema's created_at above — nothing in the product reads it and putting it on the schema would oblige every caller constructing a Business to invent one.",
      updated_at:
        "Bumped by the persistence layer on every UPDATE; write-side bookkeeping with no reader on the contract side.",
      suspended_at:
        "TASKS.md 9.3.a: staff suspension. Deliberately not on the public businessSchema -- it is staff-only state, read and written through @yourtal/contracts/staff/businesses' StaffBusinessDetail (packages/contracts/src/staff/businesses.ts), not through a business's own view of itself.",
      suspended_by_user_id: "Same as suspended_at -- staff-only, see StaffBusinessDetail.",
      suspended_reason: "Same as suspended_at -- staff-only, see StaffBusinessDetail.",
    },
  },
  {
    name: "businessMemberSchema",
    schema: businessMemberSchema,
    table: "business.business_members",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {},
    columnsWithNoField: {
      id: "A surrogate key with no meaning to any consumer of the contract. A membership is identified by (businessId, userId) — business_members_business_id_user_id_key enforces the fact the contract already assumes: one membership row per person per business.",
    },
  },
  {
    name: "billingContactSchema",
    schema: billingContactSchema,
    table: "business.billing_contacts",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {},
    columnsWithNoField: {},
  },
  {
    name: "kybDocumentSchema",
    schema: kybDocumentSchema,
    table: "business.kyb_documents",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {},
    columnsWithNoField: {},
  },
  {
    name: "mediaAssetSchema",
    schema: mediaAssetSchema,
    table: "studio.media_assets",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {},
    columnsWithNoField: {
      raw_object_key:
        "The object-store key the multipart upload targets. Storage bookkeeping the worker reads to find the source file; Studio never displays or needs it back.",
      upload_id:
        "The object store's own multipart-upload id, needed only to complete or abort it. Write-side bookkeeping, same convention as voucher.saga_id above.",
      poster_variants:
        "14.6.b: the poster sizes the worker uploaded, held here until the ready callback copies them to campaign.campaigns.poster_variants (which the campaign contract's posterVariants reads). Studio's asset view has no use for them.",
    },
  },
  {
    name: "userProfileSchema",
    schema: userProfileSchema,
    table: "identity.user_profile",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {
      ageBand:
        "DERIVED, deliberately (1.4.a). Computed from date_of_birth when the profile is read, never stored — the same call campaignSchema.status and voucherSchema.status make for their own derived fields, and for the same reason: a stored age band is a fact that goes stale the day a birthday passes with no write to refresh it.",
    },
    columnsWithNoField: {
      date_of_birth: "Holds the `ageBand` field's source. See the note on that field.",
      parent_consent_status:
        "Legacy column, kept for stored data. Internal only; no contract exposes it.",
      trust_tier:
        'F12: "the tier is never shown to users" — deliberately absent from every public contract, not merely unmapped.',
      suspended_at:
        "Enforced through the PDP's ALLOW/DENY (policies/resource_policies/user_account.yaml), never returned to any client as a field of its own — the same call identity.principal_security_state's freeze makes for itself.",
      created_at: "Audit-only. No contract exposes when an account was created.",
      updated_at: "Audit-only. No contract exposes when a profile was last changed.",
    },
  },
  {
    name: "counterDeviceSchema",
    schema: counterDeviceSchema,
    table: "store.counter_device",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {
      state:
        "DERIVED, deliberately (TASKS.md 8.1.a) — the same call campaignSchema.status and voucherSchema.status make for their own derived fields. `studio-devices.controller.ts`'s toView computes pending/paired/revoked from paired_at/revoked_at rather than storing a third, redundant copy of that fact.",
    },
    columnsWithNoField: {
      pin_hash: "Argon2id, never returned to any client — the whole point of hashing it (8.1.a).",
      credential_hash:
        "sha256 of the device's bearer secret, never returned — the plaintext secret itself is returned exactly once, from POST /api/devices/pair, and never stored at all.",
      pairing_code_hash:
        "sha256 of the one-time pairing code, never returned after issuance — same reasoning as credential_hash.",
      pairing_expires_at:
        "Internal bookkeeping for the single-use pairing window; a client never reads an unpaired device's pairing state back.",
      failed_pin_attempts:
        "Internal lockout bookkeeping (8.1.a's 5-wrong-attempts rule) — no client-facing meaning of its own.",
      pin_locked_until:
        "Internal lockout bookkeeping. A locked device learns this only as a 401 on POST /api/devices/unlock (devices.errors.ts's device_locked), never as a readable field.",
      revoked_by:
        "Audit-only — who revoked a device, not surfaced on the CounterDevice a business reads back.",
    },
  },
  {
    name: "merchantDeveloperCredentialSchema",
    schema: merchantDeveloperCredentialSchema,
    table: "business.merchant_developer_credential",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {
      secret:
        "NEVER stored (TASKS.md 8.3.a) — services/voucher's own credential store holds the real, envelope-encrypted secret; this table only indexes which business a credentialId belongs to. Returned to a client exactly once, at issue/rotate.",
      issuedAt:
        "Holds real storage under a different name — this table's own `created_at`. Kept as `created_at` rather than renamed to `issued_at` because every other table in this migration set names its own creation timestamp `created_at`; see columnsWithNoField below.",
    },
    columnsWithNoField: {
      business_id:
        "This table's own index key (which business owns this credentialId) — not itself a field on the public MerchantDeveloperCredential; the route is already scoped by :tenantId.",
      issued_by:
        "Audit-only — who issued the credential, not surfaced on the contract a business reads back.",
      created_at: "Holds the `issuedAt` field's value. See the note on that field above.",
    },
  },
  {
    name: "webhookSubscriptionSchema",
    schema: webhookSubscriptionSchema,
    table: "business.webhook_subscription",
    fieldsAwaitingStorage: {},
    fieldsWithNoColumn: {
      secretIssuedAt:
        "Holds real storage under a different name — this table's own `created_at`, same reasoning as merchantDeveloperCredentialSchema.issuedAt above.",
    },
    columnsWithNoField: {
      secret_ciphertext:
        "The signing secret, sealed (AES-256-GCM, developers/crypto/webhook-secret.ts) — never a field on the contract; returned to a client exactly once, at registration, as `RegisterWebhookResult.secret`, which register-webhook.use-case.ts adds on top of this published schema rather than storing it back.",
      secret_nonce: "The seal's own nonce. See the note on secret_ciphertext above.",
      created_at: "Holds the `secretIssuedAt` field's value.",
    },
  },
];

/**
 * Every table the migrations create, that is not the `table` of some
 * `MAPPINGS` entry above — with the reason it has none. YT-0555's second
 * criterion: a per-schema opt-in list (`MAPPINGS` itself) silently excludes
 * whatever nobody remembered to add, which is the same failure `MAPPINGS`
 * exists to catch, one level up. So the universe here is not "the schemas
 * someone thought to list" — it is `TABLES`, parsed independently from the
 * migrations themselves — and the two checks below assert every migrated
 * table is accounted for on exactly one side, the same shape YT-0536's
 * `BOUNDARY_NAMES` check applies to the fault-exercise table.
 *
 * A table that is genuinely a relation already documented under a mapped
 * schema's `fieldsWithNoColumn` (e.g. `store.listing_location` under
 * `listingSchema.locations`) says so and points back at that note rather
 * than repeating it. A table with a real, tracked, not-yet-wired contract
 * (e.g. `campaign.chapter`/`campaign.video_source`, and the question-bank
 * tables) says that too, and names the ticket boundary — YT-0555 closes the
 * business gap; it does not open new work in campaign or question-bank.
 */
const TABLES_WITH_NO_MAPPING: Readonly<Record<string, string>> = {
  "identity.profile_attribute":
    "Owner 2026-12-07 (20261207130000): a member's profile codes per source. Read only through MyProfile (profile-api.ts), which is a derived view (level, switches), never a row.",
  "identity.profile_intake":
    "Owner 2026-12-07: the partner intake idempotency log (partner, intakeRef, outcome). Server-internal; PartnerProfileResult is what a partner sees.",
  "platform.partner_profile_source":
    "Owner 2026-12-07: which partner may send which profile source, and its OIDC sector. Configuration, never published.",
  "campaign.participation_code_batch":
    "Owner 2026-12-07 (20261207140000): code batches. CodeBatch (profile-api.ts) is a derived view with redemption counts, not a row.",
  "campaign.participation_code":
    "Owner 2026-12-07: hashed codes. Never published: plain codes leave the system once, in the CSV export.",
  "campaign.participation_redemption":
    "Owner 2026-12-07: a member's redemption of a code. RedeemResult is the member-facing view of it.",
  "ledger.account":
    "Internal ledger primitive (docs/13b, YT-0552/YT-0554). No public contract mirrors a row of this table 1:1 — balanceSchema and walletHistoryEntrySchema are the derived public views, computed from ledger.entry rather than read directly off any one ledger table.",
  "ledger.transfer": "Same ledger-internals note as ledger.account above.",
  "ledger.entry":
    "The append-only ledger fact table asserted by ledger-constraints.test.ts (YT-0554's role-separation fix — yourtal_app is refused INSERT). No public contract mirrors a row of it; see ledger.account's note.",
  "ledger.allocation": "Same ledger-internals note as ledger.account above.",
  "ledger.grant": "Same ledger-internals note as ledger.account above.",
  "ledger.point_purchase": "Same ledger-internals note as ledger.account above.",
  "ledger.backing_rate": "Same ledger-internals note as ledger.account above.",
  "ledger.backing_rate_approval":
    "The two-person-approval append-only twin of ledger.backing_rate (20260925183000_rate_governance.sql) -- same ledger-internals note as ledger.account above: nothing outside the ledger reads an approval row directly.",
  "ledger.daily_proof": "Same ledger-internals note as ledger.account above.",
  "ledger.allocation_hold":
    "EM-08 (4.4.e, 20260925195500_allocation_holds.sql): a reward session's in-flight reservation against its allocation, moved only through the four SECURITY DEFINER verbs. Same ledger-internals note as ledger.account above.",
  "ledger.allocation_return": "Same ledger-internals note as ledger.account above.",
  "ledger.campaign_earning":
    "Owner decision 2026-12-04: the per-viewer running total best-score top-ups are paid against, under a row lock. Ledger-internal, like ledger.campaign_hold below; apps/api sees only grantTopUp's TopUp result.",
  "ledger.campaign_hold":
    "14.2 (20261020120826): which campaign a session's hold reserves room in, so its budget and daily cap count live holds. Same ledger-internals note as ledger.account above.",
  "ledger.burn":
    "4.3.e (20260925196000_ledger_burns.sql): the exactly-once-per-saga record behind burnForVoucher/getBurn. Same ledger-internals note as ledger.account above.",
  "ledger.burn_reinstatement":
    "K13's exactly-once reinstatement of a burn (same migration). Same ledger-internals note as ledger.account above.",
  "ledger.capture":
    "4.6.f.2 (20260926120000_ledger_captures.sql): the exactly-once-per-capture-id record behind captureVoucher, posted by the voucher service. Same ledger-internals note as ledger.account above.",
  "ledger.voucher_head_anchor":
    "4.6.h (D6, F11, 20260926121000_voucher_head_anchor.sql): voucher chain heads the voucher service anchors, folded into ledger.daily_proof's root. Same ledger-internals note as ledger.account above.",
  "platform.ledger_fake_capture":
    "1.2.d's FakeLedgerClient backing store for captureVoucher -- same reason as platform.ledger_fake_allocation above.",
  "ledger.statement":
    "10.1.b (20260929070700_ledger_settlement.sql): the weekly statement's stored snapshot, computed once from ledger.entry at generation time. Same ledger-internals note as ledger.account above -- `Statement` (ledger-internal/economy.ts) is the public projection, not a row mirror, returned by statements/disputeStatement/resolveStatementDispute/approvePayout rather than read directly.",
  "ledger.capture_recovery":
    "10.5.b (same migration): the K13 recovery line a captured-voucher dispute posts, keyed on the capture so it cannot post twice. Same ledger-internals note as ledger.account above -- CaptureRecoveryPosting (ledger-internal/capture.ts) is the public projection.",
  "ledger.incident":
    "10.3.c (20260929070900_ledger_incident_and_heartbeat.sql): the simulated pager's raised-incident row, written by SimulatedPager.Page when a background job goes stale. Same ledger-internals note as ledger.account above -- there is no HTTP route that reads a row of it back; it exists for an operator tailing the table directly, the same way a real pager tool would.",
  "ledger.job_heartbeat":
    "10.3.c (same migration): one row per scheduled ledger job (checker/repricer/proof verifier), touched every tick so ListStaleHeartbeats can tell a job that stopped running from one that is merely between ticks. Same ledger-internals note as ledger.account above.",
  "platform.ledger_fake_statement":
    "1.2.d's FakeLedgerClient backing store for statements/disputeStatement/resolveStatementDispute/approvePayout (10.1) -- same reason as platform.ledger_fake_capture above.",
  "platform.ledger_fake_capture_recovery":
    "1.2.d's FakeLedgerClient backing store for recoverCapture (10.5.b) -- same reason as platform.ledger_fake_capture above.",
  "platform.ledger_fake_liability_release":
    "1.2.d's FakeLedgerClient backing store for releaseVoucherLiability (10.1.c/10.2.b) -- idempotency only, since the fake does not model a full voucher_liability balance. Same reason as platform.ledger_fake_capture above.",
  "platform.ledger_fake_marketing_backing":
    "10.7.a's K6 parity: the debit side of platform.ledger_fake_marketing_fund, one row per grantAction call, so a region's remaining marketing cash is SUM(fund) - SUM(backing). Same reason as platform.ledger_fake_capture above -- no public contract mirrors a row of it, only the region's own remaining balance the K6 refusal reads.",
  "ledger.marketing_funding":
    "K6/EM-02 (4.4.h, 20260925195000_k6_marketing_backing.sql): a two-person funding decision for marketing cash. Same ledger-internals note as ledger.account above -- `yourtal_app` is REVOKEd from it entirely, so there is no path from a read of this table into any response this API could ever serve.",
  "ledger.receipt_package":
    "Group 2.10.b (F127, 20261021042150_receipt_packages.sql): marks a partner allocation bought at cost to pay receipt points, checked against B at COMMIT. Same ledger-internals note as ledger.account above -- `yourtal_app` is REVOKEd from it; the allocation views' `programme` is the public projection.",
  "checkout.dispute":
    "4.7.c: a viewer's dispute of one voucher and what came of it, read by the staff queue (9.4); no contract publishes its rows.",
  "store.counter_capture_log":
    "TASKS.md 8.2.b/8.2.g: this module's own audit trail, never a money source of truth (services/voucher stays that). No schema mirrors a row 1:1 -- CounterLogEntry (device's own log) and StudioRedemptionEntry (Studio's, joined with device label and location name) are both projections of it, assembled by list-today-log.use-case.ts and studio-redemptions-read-model.ts respectively, not read directly.",
  "store.counter_authorization_meta":
    "TASKS.md 8.2.b: BFF-only bookkeeping carrying an order ref/total from authorize to capture, because services/voucher's own device-mode authorize deliberately carries neither (device_routes.go's own comment). No contract publishes it at all -- it never reaches an HTTP response.",
  "checkout.saga":
    "4.7: the burn saga's own state machine, read and written only by apps/api's checkout module; no contract publishes its rows.",
  "ledger.grant_release":
    "Holdback releases (4.4.g), ledger-internal. The wallet's pending buckets are the public view, computed by the ledger, not a row mirror.",
  "ledger.release_notice":
    "Which holdback releases the worker has announced as ledger.points_unlocked (4.4.g). ledger-internal's releaseSchema is built from ledger.grant_release, not a row mirror of this table.",
  "ledger.escrow":
    "Escrow holds (9.4.b, 20260926015000_ledger_escrow.sql), ledger-internal. ledger-internal's escrowSchema is built by the ledger route and leaves out the available/pending split, so it is not a row mirror. Same ledger-internals note as ledger.account above.",
  "ledger.escrow_release":
    "The exactly-once release of an escrow (same migration). escrowSchema's state is derived from it. Same ledger-internals note as ledger.account above.",
  "ledger.risk_flag":
    "TASKS.md 10.4/10.5 (20260929070200_risk_flag_and_activity.sql): the real RiskGate's manual-review queue, ledger-internal. `ledger-internal/risk.ts`'s riskFlagSchema and `staff/risk-queue.ts`'s staffRiskFlagSchema are both built by the ledger's own route from this row plus a joined escrow state, not a row mirror -- same reason ledger.escrow above is not one either.",
  "ledger.points_expiry_notice":
    "TASKS.md 10.2.d (same migration): unnotified 30/7-day points-expiring warnings. `ledger-internal/expiry.ts`'s expiryNoticeSchema is built by the ledger's own route (it joins ledger.account for userId/region and reads the CURRENT balance fresh, not what this row stored at notice time). Same ledger-internals note as ledger.account above.",
  "platform.delivery_log":
    "TASKS.md 10.4.c (EW-18, 20260929070300_delivery_log.sql): one row per signed HLS request apps/worker's delivery-log-ingest job recognised in the nginx access log. No contract publishes a row of it -- `deliveryCoverage(sessionId)`'s answer is a derived verdict (matches/gap_detected/unknown), not a projection of this table's columns.",
  "voucher.expiry_outbox":
    "TASKS.md 10.2.b (20260929070500_voucher_expiry.sql): the voucher expiry sweep's own outbox to the ledger, drained in-process by ledgerpost.Poster (Go) -- same shape voucher.capture_outbox already has, and voucher-internal has no contract for that one either.",
  "platform.ledger_fake_risk_flag":
    "TASKS.md 10.5 (20260929070600_ledger_fake_risk_flag.sql): the fake ledger's own backing store for the risk queue, seeded directly by a staff-console test since LEDGER_MODE=fake never runs the real RiskGate. Same reason as platform.ledger_fake_capture above -- an internal fixture table, not a public contract's source.",
  "ledger.quote":
    "Stored quotes (4.1.b), ledger-internal. ledger-internal's quoteSchema is what callers see, built by the ledger route, not a row mirror.",
  "ledger.quote_lock": "Same as ledger.quote: an append-only lock record for a stored quote.",
  "ledger.listing_price":
    "The ledger-owned listing price (4.9.a). ledger-internal's priceListingResultSchema is the public view; apps/api reads only listing id and points.",
  // pg-boss's own schema, installed verbatim from its v40 construction plan by
  // 20260921234000_pgboss_schema.sql (YT-0040). These are a VENDOR's internal
  // tables, not this project's: nothing in `packages/contracts` describes them,
  // nothing should, and a public contract mirroring a queue row would couple our
  // API shape to a dependency's migration history. They are mapped here rather
  // than excluded from the scan because this ledger IS the record of that
  // decision -- the gate's whole point is that a schema arriving with no entry
  // anywhere fails the same day, and "it is a vendor's" has to be written down
  // rather than assumed by the next reader.
  //
  // Read through `pgboss.job`/`pgboss.queue` directly for observability
  // (packages/queue/src/observability.ts) rather than through a contract: YT-0027
  // owns graphing it, and a SELECT on a vendor table is honest about what it is.
  "pgboss.job":
    "pg-boss's job table -- vendor-internal, installed by its own v40 construction plan (YT-0040). No public contract mirrors a queue row, and one should not: it would tie our API shape to pg-boss's migration history. Queried directly by packages/queue/src/observability.ts.",
  "pgboss.job_common": "Same pg-boss vendor-schema note as pgboss.job above (YT-0040).",
  "pgboss.job_dependency": "Same pg-boss vendor-schema note as pgboss.job above (YT-0040).",
  "pgboss.queue": "Same pg-boss vendor-schema note as pgboss.job above (YT-0040).",
  "pgboss.queue_stats":
    "Same pg-boss vendor-schema note as pgboss.job above (YT-0040). Unused at runtime -- the client sets persistQueueStats:false, because pg-boss maintains this partition with CREATE TABLE under whichever role calls supervise(), and yourtal_app holds no DDL grant (docs/14 section 8).",
  "pgboss.schedule": "Same pg-boss vendor-schema note as pgboss.job above (YT-0040).",
  "pgboss.subscription": "Same pg-boss vendor-schema note as pgboss.job above (YT-0040).",
  "pgboss.version":
    "Same pg-boss vendor-schema note as pgboss.job above (YT-0040). Holds the single row '40' -- the schema version the migration installs and the pinned pg-boss 12.30.0 client expects. A drift between the two is a real defect, which is why the dependency is pinned exact rather than caret-ranged.",
  "pgboss.warning": "Same pg-boss vendor-schema note as pgboss.job above (YT-0040).",
  "pgboss.bam": "Same pg-boss vendor-schema note as pgboss.job above (YT-0040).",
  // 5.1.e (F106): the payment simulation's own storage. It stands in for Stripe,
  // so its rows are Stripe's objects as Stripe's API returns them, not ours: no
  // contract here mirrors them, the same call as pg-boss's vendor tables above.
  "paysim.object":
    "5.1.e (F106, 20261020134318_paysim.sql): the payment simulation's Stripe objects as jsonb. They are Stripe's API shapes, read only by packages/paysim; the app sees them through the Stripe driver, never as a contract.",
  "paysim.idempotency": "Same as paysim.object: the simulation's Idempotency-Key records.",
  "paysim.delivery": "Same as paysim.object: the simulation's webhook delivery queue.",
  // Group 3.9 (20261021025420_oidc_provider.sql): YourTal as an OpenID Connect
  // provider. Apps see these only through the protocol (ID tokens, events).
  "oidc.model":
    "Group 3.9: oidc-provider's adapter storage (codes, grants, sessions, interactions) as the library's jsonb. The library's shapes, never a contract; apps see tokens, not rows.",
  "oidc.subject":
    "Group 3.9: the pairwise sub per (sector, user). Reaches an app only as the ID token's sub claim, never as a row.",
  "oidc.app_consent":
    "Group 3.9: what a person shares with each app now; the interaction API returns a derived screen and claim list (oidc/interaction.ts), not the row.",
  "oidc.teen_invite":
    "Legacy table, kept for stored data and erasure: no API reads or writes it any more. The code is only ever a hash here.",
  "oidc.event_outbox":
    "Group 3.9: signed events waiting for an app. Leaves YourTal only as a Security Event Token (docs/26 §2.3), never as a row.",
  "oidc.sign_in_log":
    "Group 3.9: one row per completed sign-in and per refusal, for staff and rate limits. Server-internal.",
  // Spambank Stage 1 (20261128090000_spambank.sql, BUILD.md section 6). The
  // mail API's contracts (packages/contracts/src/spambank/*) are the wire
  // shapes, written by T2, T4, T5, T6 and T7; none mirrors one of these rows.
  "spambank.mailbox":
    "Spambank T1: one mailbox per account. The management API returns a derived status (state, address, quota), never the row.",
  "spambank.retired_name":
    "Spambank T1: names that were ever given out, so none is reused. Server-internal; never returned.",
  "spambank.ingested_message":
    "Spambank T1: ingest idempotency and the auto-reply decision per message, purged after 30 days. Server-internal.",
  "spambank.lead":
    "Spambank T1: brands that mailed users, one list per region. The staff leads API (spambank/staff.ts) returns a derived view with recipient counts, not the row.",
  "spambank.lead_sighting":
    "Spambank T1: which mailbox saw which brand; only ever counted into a lead's recipients. Server-internal.",
  "spambank.autoreply_domain":
    "Spambank T1: per-domain throttle and opt-out for the counter-spam reply. Server-internal; the opt-out page takes a signed link, not a row.",
  "spambank.autoreply":
    "Spambank T1: one row per counter-spam reply, for audit and bounce matching. Server-internal.",
  "spambank.autoreply_day":
    "Spambank T1: the global daily cap's counter and the bounce and complaint tallies the auto-pause reads. The staff API returns today's totals, not the row.",
  "spambank.control":
    "Spambank T1: the singleton pause and daily-cap state. The staff auto-reply API returns a derived view.",
  "spambank.blocklist_check":
    "Spambank T1: one row per DNS blocklist lookup. The staff API returns the latest results derived from it.",
  "spambank.send_count":
    "Spambank T1: recipients a mailbox sent to per UTC day, for the 100-a-day cap. Server-internal.",
  "spambank.unsubscribe":
    "Spambank T1: one row per one-tap unsubscribe. Only counted (marketersUnsubscribed); the unsubscribe API returns a status, not the row.",
  "spambank.statement_offer":
    "Spambank T1: attachments offered to SnapApp. Reaches SnapApp only as a signed event and the attachments/fetch route, never as a row.",
  "spambank.reply_inbox_message":
    "Spambank T7 (20261128120000_spambank_autoreply.sql): which bounce, complaint or answer to the reply address was already counted, purged after 30 days. Server-internal.",
  "spambank.app_event_outbox":
    "Spambank T1: signed mail events waiting for SnapApp (B8). Leaves YourTal only as a Security Event Token, never as a row.",
  // SpamBank pay-to-reach (20261207180000_spambank_pay_to_reach.sql). The member and
  // sender APIs (packages/contracts/src/spambank/reach.ts) return derived views.
  "spambank.reach_rule":
    "Pay-to-reach: per-region price bounds, invoice lifetime and blocking thresholds. Returned only inside the member's derived settings view.",
  "spambank.reach_price":
    "Pay-to-reach: the member's own price. Returned as part of the derived settings view.",
  "spambank.reach_invoice":
    "Pay-to-reach: one invoice per held message. Members and senders see derived views (no mailbox id, no message id).",
  "spambank.reach_payment":
    "Pay-to-reach: simulated payment attempts. Server-internal; the pay route returns the invoice's new status.",
  "spambank.sender_block":
    "Group blocking: per-region sender state. Members and staff see derived views with floored counts.",
  "spambank.sender_block_vote":
    "Group blocking: one vote per member per sender. Only ever counted; never returned.",
  "spambank.sender_block_event":
    "Group blocking: append-only audit trail. Staff see derived rows without member identity.",
  "platform.idempotency":
    "The @yourtal/idempotency package's own dedupe store (packages/idempotency/src/postgres-store.ts) — infrastructure, not a domain contract.",
  "platform.region_setting":
    "1.2.f's per-region economy settings (F12/F23) -- a config store, not a domain entity. `regionSettingSchema` (ledger-internal/settings.ts) types the getSettings/proposeSetting/approveSetting operations, not a row-shaped public contract, and is listed in openapi.test.ts's NOT_PUBLISHED for the same reason.",
  "platform.ledger_fake_allocation":
    "1.2.d's FakeLedgerClient backing store (platform.ledger_fake_*), shared by api and worker so `LEDGER_MODE=fake` behaves like the real service. It exists only to give the ledger-internal operations (1.2.a, themselves listed in openapi.test.ts's NOT_PUBLISHED) real semantics before 4.1 lands; nothing reads a row of it directly the way a domain contract would, and 4.9.e retires the whole fake once every live route exists.",
  "platform.ledger_fake_hold":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above.",
  "platform.ledger_fake_campaign_earning":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above: the fake's copy of ledger.campaign_earning.",
  "platform.ledger_fake_grant":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above.",
  "platform.ledger_fake_burn":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above.",
  "platform.ledger_fake_escrow":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above.",
  "platform.ledger_fake_backing_rate":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above.",
  "platform.ledger_fake_quote":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above.",
  "platform.ledger_fake_rate_proposal":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above.",
  "platform.ledger_fake_marketing_fund":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above.",
  "platform.ledger_fake_point_purchase":
    "Same FakeLedgerClient note as platform.ledger_fake_allocation above.",
  "platform.voucher_fake_batch":
    "1.2.d's FakeVoucherClient backing store (platform.voucher_fake_*) -- same reason as platform.ledger_fake_allocation above, for voucher-internal (1.2.b) instead of ledger-internal.",
  "platform.voucher_fake_voucher":
    "Same FakeVoucherClient note as platform.voucher_fake_batch above.",
  "platform.voucher_fake_gift": "Same FakeVoucherClient note as platform.voucher_fake_batch above.",
  "platform.voucher_fake_escrow":
    "Same FakeVoucherClient note as platform.voucher_fake_batch above.",
  "voucher.escrow":
    "13.22 (20260930090159_charity_auction.sql): an auction's escrowed voucher. voucher-internal/escrow.ts is built by the voucher service's route joined with the reminted voucher, not a row mirror.",
  "auction.auction":
    "13.22: the auction row. auction/auction.ts's Auction is a projection (charity joined, bidder identities dropped, the viewer's own standing added), never a row mirror.",
  "auction.bid":
    "13.22: bids and their payment holds. Never published: no bidder identity leaves the server.",
  "auction.settlement":
    "13.22: the one settlement per auction. Read server side only; Auction.outcome is its public face.",
  "auction.receipt": "13.22: which parties were sent a receipt. Internal bookkeeping.",
  "voucher.gift":
    "13.20 (20260930044002_voucher_gift.sql): a gift's two vouchers and two people. voucher-internal/gifts.ts's voucherGiftSchema is built by the voucher service's route, joined with the reminted voucher, not a row mirror; wallet-gift.ts is the viewer's projection of that.",
  "platform.voucher_fake_authorization":
    "Same FakeVoucherClient note as platform.voucher_fake_batch above.",
  "platform.voucher_fake_capture":
    "Same FakeVoucherClient note as platform.voucher_fake_batch above.",
  "platform.voucher_fake_kill_switch":
    "Same FakeVoucherClient note as platform.voucher_fake_batch above.",
  "platform.voucher_fake_credential":
    "Same FakeVoucherClient note as platform.voucher_fake_batch above.",
  "voucher.merchant_signature_seen":
    "Same redemption-network note as voucher.authorization below -- a merchant-terminal signature replay-protection table (20260925194200), not a row a holder or merchant ever reads directly.",
  "platform.sim_outbox":
    "1.6's shared simulated-driver outbox (red line 11) -- infrastructure a reviewer reads through /dev/inbox, not a domain contract any consumer parses.",
  "staff.audit_event":
    "9.1.a's append-only audit trail of every staff console action -- written by the staff module's interceptor, never a domain contract any consumer parses.",
  "staff.user_suspension":
    "9.4.b (20260928120000): which ledger escrow a staff suspension moved a user's points into, so `release` can find it again -- the ledger client has no \"active escrow for this user\" query of its own. Internal bookkeeping only; what a client actually sees (`suspendUserResultSchema`/`releaseUserResultSchema`) mirrors the ledger's own Escrow shape, not a row of this table.",
  "staff.dispute_resolution":
    "TASKS.md 10.5.b (20260929070900): which capture and ledger recovery-posting id a K13 dispute's resolution used, so a resolved voucher leaves the queue (checkout.dispute itself stays append-only, its own outcome never changes) and cannot be resolved twice. Internal bookkeeping only; what a client sees (`disputeResolutionResultSchema`) is the ledger's own CaptureRecoveryPosting shape, not a row of this table.",
  "staff.economy_proposal":
    "9.5's pending-approval read model. Deliberately a partial mapping, not a full one: economyProposalSchema (staff-economy.ts) exposes only id/kind/region/summary/proposedBy/approvedBy/status/reason/createdAt/decidedAt -- `payload` and `result` (the ledger's own request/response, which for a rate_change proposal carries B) and `decision_note` are read by the API but never serialised to a client, the same 'not every column reaches a contract' shape platform.partner_credential states above.",
  "platform.demo_login":
    "13.1.a: the demo logins the last demo reset made, for the staging review guide (13.2). Gated out of production with the reset itself; no domain contract reads it.",
  "platform.dev_clock_audit":
    "2.3.d's append-only audit trail for /dev/clock -- a reviewer's own action log, gated out of production by APP_ENV, never a domain contract any consumer parses.",
  "platform.partner_credential":
    "TASKS.md 8.4.a (20260927190000_partner_actions.sql): the HMAC signing secret for a partner integration (snap-app) -- held in plaintext because verification needs the key material itself, not a hash (docs/16, Helios red line 11: simulated/demo-only). Never read back through any endpoint.",
  "platform.partner_link":
    "TASKS.md 14.3.a: a lasting partner link (partner, user, region, revoked). Read back only through linkedAppSchema (me/linked-app.ts) and partnerLinkResultSchema, each a partial projection (id as linkId, created_at as linkedAt/createdAt); user_id and revoked_at never reach a client.",
  "platform.partner_receipt":
    "TASKS.md 8.4.a: the (partner, receipt hash) dedup/audit row behind grant-partner-action.use-case.ts's duplicate check. No contract mirrors it -- POST /api/partners/actions only ever returns partnerActionResultSchema's {granted, points}.",
  "store.listing_location":
    "The join table behind listingSchema.locations, named in that mapping's fieldsWithNoColumn above. A pure many-to-many join on two foreign keys, with no field of its own to map.",
  "store.listing_price_revision":
    "Settlement-value audit trail (YT-0130/131/132). No public contract — a merchant reads the result through listingSchema's settlement value, never this row.",
  "store.settlement_decrease_request":
    "Two-person-approval workflow table for a material settlement decrease (YT-0575). No public contract; its state is surfaced through the approval endpoint's own response.",
  "store.voucher_batch_request":
    "7.4.c's voucher-batch request row. No public contract -- its response shape is defined only in apps/api's own store module (VoucherBatchRequestRepository), since approval and minting through 4.5 are Phase 9's (9.2.c) and that surface does not exist yet to publish a stable shape for.",
  "voucher.batch":
    "The issuance batch named in voucherSchema's columnsWithNoField.batch_id above — carries the funding record and two-person approval (YT-0141). No public contract of its own for the same reason: a holder has no business knowing which batch minted their voucher.",
  "voucher.code_custody":
    "Holds the voucher's SHA-256 lookup hash and envelope-encrypted display copy (docs/15 rule 7, see voucherSchema's code note above). yourtal_app cannot read this table in full; no public contract represents it, by design.",
  "voucher.event":
    "Append-only voucher lifecycle event log backing voucher-lifecycle.ts's state derivation. No public contract mirrors an event row directly.",
  "voucher.authorization":
    "Redemption-network internals (20260920000016_redemption_network.sql) — merchant-terminal authorization plumbing. No public contract; a holder or merchant never reads this table's rows directly.",
  "voucher.capture": "Same redemption-network note as voucher.authorization above.",
  "voucher.refund": "Same redemption-network note as voucher.authorization above.",
  "voucher.merchant_credential": "Same redemption-network note as voucher.authorization above.",
  "voucher.kill_switch": "Same redemption-network note as voucher.authorization above.",
  "voucher.redemption_attempt": "Same redemption-network note as voucher.authorization above.",
  "voucher.capture_outbox":
    "4.6.f's outbox row, written in the same transaction as the capture it names (voucher.capture, mapped above). apps/worker reads it to post captures to the ledger; no public contract represents it, the same reasoning as the redemption-network tables above.",
  "voucher.webhook_outbox":
    "8.3.e's outbox row, written in the same transaction as the capture/refund/expiry it names. apps/worker drains it onto the 8.3.c webhook-delivery queue over voucher-internal/webhook-events.ts's schemas (already NOT_PUBLISHED in openapi.test.ts, same reasoning as releaseSchema) — same shape as voucher.capture_outbox above, no public contract either.",
  "watch.coverage":
    "The raw evidence rows behind watch-coverage.ts's range arithmetic (YT-0120/YT-0551). That module exports functions and types over server-computed ranges, not a persisted object schema, so there is no contract to map.",
  "watch.open_view_session":
    "11.2.b's Open Viewing rate-limit bookkeeping (F12's per-IP daily cap and one-concurrent-session rule). Deliberately server-internal, same reasoning as watch.checkpoint_nonce below: a client never reads a row of this table back (only the derived sessionId/manifestUrl the controller mints), and ip_hash exists to be compared against, never surfaced.",
  "watch.checkpoint_nonce":
    "The spend record that makes a checkpoint token single-use (YT-0121). watch-checkpoint-token.ts's CheckpointClaims is what a token CARRIES, not what this table stores — the row exists to be conflicted with, and its columns are the burn's own bookkeeping. Deliberately has no public contract: a nonce is a value a client presents once and must never be able to enumerate or read back.",
  "watch.checkpoint_issue":
    "5.1.b/EW-08's single-live-issuance bookkeeping: which nonce (and its expiry) is currently outstanding for a (session, checkpoint), so a repeated issue request while one is still live returns the SAME token instead of minting a second. Same reasoning as watch.checkpoint_nonce above — this is server-internal state a client presents against, never a shape any contract describes.",
  "campaign.chapter":
    "Already declared as a relation under campaignSchema.chapters above. campaignChapterSchema also exists standalone (packages/contracts/src/campaign/campaign-chapter.ts) but has not been given its own MAPPINGS row — a tracked gap in the campaign module, out of YT-0555's scope (business module only).",
  "campaign.video_source":
    "Already declared as a relation under campaignSchema.videoSource above. campaignVideoSourceSchema also exists standalone but has not been given its own MAPPINGS row — same tracked gap as campaign.chapter, out of YT-0555's scope.",
  "campaign.question":
    "question-bank.ts/presented-question.ts define contract schemas for this table's data; neither has a MAPPINGS row yet — a tracked gap in the question-bank module, out of YT-0555's scope (business module only).",
  "campaign.question_answer_key": "Same question-bank note as campaign.question above.",
  "campaign.question_position_stat":
    "Aggregate first-attempt counters per question position for the campaign report (reached, attempted, correct, latency). Read only through report.ts's floor-gated questionFunnel, never as rows.",
  "watch.quiz_attempt":
    "Owner decision 2026-12-04: one row per quiz attempt (1 = in-content, 2+ = retries). quiz-retry.ts's QuizRetryStatus/QuizRetryResult are what a viewer sees; the rows themselves (question ids, expiry) are server-internal.",
  "reward.campaign_basket":
    "docs/16 X2: one cash pool per campaign. RewardBasket (reward/reward-basket.ts) is a projection: cash_* columns become a nested `cash` view with a derived refundableMinor, and cash_simulated is always true, so there is no 1:1 MAPPINGS row.",
  "reward.basket_line":
    "docs/16 X2: RewardBasket.lines items (basketLineViewSchema) carry these columns camelCased, minus campaign_id/region (the parent's), inlined in RewardBasket rather than mapped on their own.",
  "reward.holding":
    "docs/16 X6: WalletHolding is a projection (id as holdingId, external_ref/line_no/user_id/region server-internal, businessName joined from the business), and business_points rows are summed into WalletBusinessPoints.",
  "competition.business_permit":
    "docs/16 AB: a business's permit per jurisdiction, set by an admin. CompetitionPermit is the projection (set_by is server-internal).",
  "competition.competition":
    "docs/16 AB: StudioCompetition/MemberCompetition are projections (id as competitionId; seed_secret never leaves until the draw publishes it as CompetitionDraw.seed; created_by is server-internal).",
  "competition.entry":
    "docs/16 AB: BusinessCompetitionEntry is the avatar-only projection (user_id and region never leave the server).",
  "competition.draw":
    "docs/16 AB: CompetitionDraw is the projection, inlined in StudioCompetition/MemberCompetition; winner_entry_id and drawn_by are server-internal.",
  "competition.audit":
    "docs/16 AB: CompetitionAuditRow is the projection, read only by GOD's staff audit.",
  "tender.tender":
    "docs/16 AB: MemberTender/OpenTender are projections (user_id never reaches a bidder; accepted_bid_id is shown as the won offer's state).",
  "tender.bid":
    "docs/16 AB: TenderOffer (member side) and OpenTender.myBid (business side) are projections; placed_by and region are server-internal.",
  "tender.award":
    "docs/16 AB: TenderAward is the projection of the simulated voucher (user_id, bid_id, commission_minor server-internal).",
  "tender.audit": "docs/16 AB: the tender's audit trail; server-internal, no contract.",
  "reward.cash_sim_entry":
    "docs/16 X5: the simulated cash ledger. Never returned as rows; WalletCash is its sum (available vs held back) for one member.",
  "reward.cash_pool_event":
    "docs/16 AA2: one row per pool movement (deposit, payout, refund). CashPoolLedger.events is a projection (id/external_ref/region server-internal, rail_ref as railRef).",
  "reward.voucher_issue":
    "docs/16 AA1: server-internal bookkeeping for a basket voucher's reserve/activate saga; the voucher itself is read from the voucher service.",
  "reward.holding_event":
    "docs/16 AA3: WalletActivity's item lines are a projection of these rows (user_id/region/holding_id/external_ref server-internal).",
  "reward.cash_request":
    "docs/16 AA3: CashRequestView is a projection (rail, rail_ref, settles_at, user_id and region server-internal).",
  "reward.partner_outlet":
    "docs/16 AA4: PartnerOutlet is a projection; the uplift budget and spend become one derived upliftBudgetLeftMinor.",
  "reward.outlet_spend":
    "docs/16 AA4: OutletSpendView is a projection; cash and uplift become the funding lines, and code_hash is never returned.",
  "reward.trade_offer":
    "docs/16 AA5: TradeOfferView is a per-viewer projection: user ids become direction plus the counterpart's avatar name, which is never a column here.",
  "reward.trade_audit": "docs/16 AA5: TradeOfferList.offers[].audit items, inlined there.",
  "reward.outlet_settlement":
    "WP2-T5: OutletSettlement is a projection (outlet name joined in, business_id only in the staff view; approved_by, region and the outlet foreign key are server-internal).",
  "reward.trade_counter":
    "WP2-T6: TradeOfferView.counter (title and kind only) is a projection of the recipient's swap holding; the holding id, region and open flag are server-internal.",
  "reward.member_payout_account":
    "WP1-T5: MemberPayoutAccountView is a projection (state derived from payouts_enabled and details_submitted, bank_last4 as bankLast4; account_ref, provider and region server-internal).",
  "reward.cash_payout":
    "WP1-T6: the payout saga behind a cash-out; CashRequestView and StaffCashOutRow carry its status, failure code and last4, never the row (transfer/payout refs and attempt server-internal).",
  "reward.terms_acceptance":
    "WP1-T9: WalletTermsAcceptance reports accepted-or-not per feature for the current version; the rows themselves are never returned.",
  "reward.holding_pickup":
    "WP3-T4: the member sees the one-time code once, at issue (HoldingPickupCode); the counter sees the item title and avatar name only. code_hash, device_id and business_id are never returned.",
  "reward.holding_claim":
    "WP3-T5: HoldingClaimView (member) and StudioHandover (business) are projections; the business gets the avatar snapshot (businessFacingMemberSchema) and never user_id or region.",
  "reward.loyalty_programme":
    "WP3-T7: a business's scheme (name, points label); read as part of WalletLoyaltyAccount, no contract of its own.",
  "reward.loyalty_account":
    "WP3-T7: WalletLoyaltyAccount is a projection (balance and the avatar-held member number; user_id and region server-internal).",
  "reward.loyalty_credit":
    "WP3-T7: server-internal bookkeeping, one row per credited holding (retry-safe); never returned.",
  "identity.avatar_inbox_item":
    "WP4-T2: AvatarInboxItem is a projection (sender_label as senderLabel, created_at as createdAt); user_id, region, business_id and dedupe_key are server-internal and never reach a business.",
  "identity.avatar_message":
    "WP4-T6: the record of a business's message to an avatar (limits and audit); the business is only ever told AvatarMessageSent, never where it went, and the row is never returned.",
  "campaign.question_response":
    'Per-user checkpoint answers with their server-measured latency (YT-0122). Deliberately has no public contract and never will: `yourtal_app` holds INSERT and NO SELECT on it, so the application cannot read a row back — that missing grant IS the criterion "never exposed per-user to the business". A contract schema would describe a shape no application code can legitimately construct from a read.',
  "campaign.question_option": "Same question-bank note as campaign.question above.",
  "identity.principal_security_state":
    "The 72h SIM-swap / account-recovery freeze read into AsyncPrincipalResolver.resolve() (YT-0582, docs/14 section 5). No public contract — a principal's freeze is enforced through the PDP's ALLOW/DENY, never returned to any client as a field of its own.",
  "identity.credential":
    "YT-0540. One row per (userId, kind) holding an Argon2id hash — never returned to any client, and secret_hash is never a field on a public contract by construction. Adding a phone-OTP or OIDC kind (YT-0541) is a new row, not a new mapping.",
  "identity.passkey":
    "Passkeys: one row per WebAuthn credential, hanging off the account's 'passkey' row in identity.credential. public_key and sign_count never leave the server; PasskeySummary (identity/sign-in-methods.ts) is a projection of name and dates, so there is no 1:1 MAPPINGS row.",
  "identity.session":
    "YT-0540. The server-side session record behind AuthService/SessionService — id is a SHA-256 hash of an opaque bearer token, never readable back through any endpoint (see auth.service.test.ts's own proof of that). AuthController's own responses carry the raw token once, at issuance; this row is never serialised.",
  "identity.verification_token":
    "YT-0540. Password-reset and email-verification tokens, hashed at rest like identity.session.id above. Single-use via consumed_at (see the migration's own header); no public contract represents a row of it, only the confirm endpoints' generic ok/token_invalid outcome.",
  "identity.guardian_consent":
    "Legacy table, kept for stored data and erasure: no API reads or writes it any more. token_hash is hashed at rest and guardian_email is never returned.",
  "business.team_invitations":
    "TASKS.md 7.1.c. Email-invite tokens, hashed at rest like identity.verification_token above (token_hash, not the token). No public contract represents a row of it — the invite endpoint returns only the created invitation's business-facing fields (never token_hash), and acceptance is the same generic ok/refusal outcome identity.verification_token's confirm endpoints use.",
  "identity.staff_role":
    "1.5.b (20260926000000_identity_staff_role.sql): who holds a staff role, written only by `pnpm staff:add <email> <role>`. GET /api/me's staffRoles is a derived list of role names (get-me.use-case.ts), not a row mirror, so there is no MAPPINGS entry — same convention as identity.credential/identity.session above for a table no endpoint returns a row of.",

  // MeModule -- TASKS.md 5.4/5.5, this pass's own ticket. Same reasoning as
  // route-drift.test.ts's KNOWN_OUT_OF_SCOPE entries for these same routes:
  // a full packages/contracts row-mirror schema is separate work from
  // standing the module up, and each endpoint's own response shape (never a
  // raw row) is asserted by me.controller.e2e.test.ts / streak.service.test.ts
  // instead.
  "identity.consent_record":
    "Mirrored by @yourtal/consent's consentRecordSchema — a DIFFERENT package's contract, by that package's own design (its consent-record.ts header). This gate only ever compares packages/contracts schemas against migrations, so it cannot see that mapping and needs it named here instead of there.",
  "identity.god_group_consent":
    "god/TASKS.md 9.1: mirrored by @yourtal/consent's godConsentRecordSchema (god-group-notice.ts), a different package's contract for the same reason identity.consent_record's is.",
  "identity.god_group_consent_status":
    "god/TASKS.md 9.1: the trigger-kept current row of identity.god_group_consent, read back as the same godConsentRecordSchema (decided_at as recordedAt); consent_id is internal bookkeeping.",
  "identity.avatar_retired_name":
    "Avatar identity (owner 2026-12-05): names ever given out, so none is reused. Server-internal; never returned.",
  "identity.avatar":
    "Avatar identity: GET /api/avatar/me returns a derived avatarSchema (the email comes from spambank.mailbox, each contact as a state), never the row; the provider references and regeneration window are server-internal.",
  "me.interest":
    "MeModule -- TASKS.md 5.4, this pass's own ticket. GET/PUT /api/me/interests returns/accepts only `nodeIds: string[]` (interests.controller.ts) — no schema mirrors the row's own user_id/created_at.",
  "me.follow":
    "MeModule -- TASKS.md 5.4, this pass's own ticket. GET /api/me/follows returns `{businessId, region}` per follow (follow.repository.ts's FollowedBusiness), a projection, not a row mirror.",
  "me.save":
    "MeModule -- TASKS.md 5.4, this pass's own ticket. GET /api/me/saves returns only `campaignIds: string[]` — no schema mirrors the row.",
  "me.link_code":
    "MeModule -- TASKS.md 5.4.c, this pass's own ticket. A server-internal one-time code; POST /api/me/linked-apps/code returns `{code, expiresAt}` once, at issuance, never a row read back.",
  "me.streak_state":
    "MeModule -- TASKS.md 5.5.a, this pass's own ticket. GET /api/me/streak returns `{currentLength, lastCountedDate, grantsIssued}` (streak.controller.ts) — the row's own day3Granted/day7Granted bonus-idempotency flags stay internal.",
  "me.notification":
    "MeModule -- TASKS.md 5.5.b, this pass's own ticket. No packages/contracts schema yet for the notification response shape.",
  "me.notification_preference":
    "MeModule -- TASKS.md 5.5.b, this pass's own ticket. GET/PUT .../preferences works in `{category: pushEnabled}` pairs (notifications.controller.ts), not a row mirror.",
  "me.voucher_expiry_warning":
    "Worker-only claim row (13.3.i): apps/worker's voucher-expiring job inserts it with the notification it guards. No endpoint reads it.",
  "me.viewer_setting":
    "MeModule -- TASKS.md 6.7.a, this pass's own ticket. GET/PUT /api/me/settings/autoplay returns/accepts only `{autoplay}` (settings.controller.ts) -- the row's own user_id/updated_at stay internal. `autoplaySettingSchema` (me/autoplay-setting.ts) mirrors the VALUE, not the row.",
  "me.viewer_theme":
    "MeModule -- TASKS.md 13.16.a. GET/PUT /api/me/settings/theme returns only `{theme}`; `themeSettingSchema` (me/theme-setting.ts) mirrors the VALUE, not the row.",
  "me.viewer_area":
    "MeModule -- F116 (group 1.6.g). GET/PUT/DELETE /api/me/settings/area returns `{area}` as a summary of the postcode (`areaSummarySchema`, areas/area-schema.ts), not the row: user_id, region and updated_at stay internal.",
  "feed.pacing_state":
    "TASKS.md 7.7.b, this pass's own ticket. Advisory per-campaign daily serve counter (pacing-state.repository.ts) -- an internal ranking input, never read by any client; nothing in FeedResponse mirrors served_today.",
  "charity.charity":
    "13.21.a: composed into charityDetailSchema/publicCharitySchema (charity/charity.ts); payout_reference, applied_by and decided_by stay server-side.",
  "charity.member":
    "13.21.c: which users administer a charity (the charity_admin role); an authorization input, never listed.",
  "charity.decision":
    "13.21.a: append-only audit of staff approve/reject; the latest reason surfaces as charityDetailSchema.rejectionReason.",
  "feed.boost":
    "13.23.a: a campaign's boost setting. Returned through boostViewSchema.setting (studio/boost.ts), a composed view with the campaign's delivery totals, not the row.",
  "feed.boost_spend_day":
    "13.23.b: the per-day budget counter the auction books against, in thousandths of a minor unit; clients see boostViewSchema.days, rounded to whole minor units.",
  "feed.boost_impression":
    "13.23.b: one row per slot won, for the average price paid; aggregated into boostViewSchema, never listed.",
  "feed.boost_charge":
    "13.23.c: mirrored by boostChargeSchema (studio/boost.ts) joined with the campaign title; business_id and region stay server-side. 5.1.a added the GST split (subtotal_minor, tax_minor) and batch_id, the batch that charged it.",
  "feed.boost_charge_batch":
    "5.1.a (F118): boost days charged together once they reach the processor's minimum; written before the charge so a retry reuses its key. Internal to boost-settle; Studio sees the per-day boost_charge rows.",
  "payment.customer":
    "5.1.a: an owner's provider customer id, used server-side for checkouts and saved-card charges; never returned.",
  "payment.saved_card":
    "5.1.a: mirrored by savedCardSchema (billing/billing.ts) -- brand, last4 and expiry only; the provider refs stay server-side.",
  "payment.card_setup":
    "5.1.a: one card-saving checkout, matched to its webhook; the client sees only startCardSetupResultSchema's checkoutUrl or card.",
  "payment.card_purchase":
    "5.1.a: mirrored by cardPurchaseSchema (billing/billing.ts) for the return page; provider refs, the idempotency key and review_reason stay server-side. 14.13 added tier_key, cardPurchaseSchema.tierKey. 5.1.g (F123) added the refund columns (refund_proposal_id, refund_requested_by, refund_ref, refunded_at) and status refunded; staff see them through parkedPurchaseSchema (staff/staff-parked-purchases.ts), Studio sees only the status.",
  "payment.budget_alert":
    "14.13.b (F121): one row per 50/80/100% alert on a package or a campaign budget, unique per subject and threshold. Composed into budgetAlertSchema (billing/billing.ts) with the campaign's title; business_id, region and notified_at stay server-side.",
  "payment.provider_event":
    "5.1.a: the webhook inbox (claimed event ids), infrastructure for exactly-once handling; no client reads it.",
  "invoice.issue_skip":
    "5.3: sources the invoice job could not invoice (business gone, invalid payload), remembered so the job leaves them out of its next batches for a while. Infrastructure; no client reads it.",
  "invoice.counter":
    "5.3 (20261020164821_invoice_tax_invoices.sql): one gapless invoice-number counter per region, locked by the issuer in the transaction that inserts the invoice. Infrastructure; no client reads it.",
  "invoice.invoice":
    "5.3: mirrored by invoiceSchema (invoice/invoice.ts), composed with the issuer, buyer and lines; the table stores the issuer's and buyer's details as flat issuer_*/buyer_* snapshot columns, and seq (the number's counter value) and source_id stay server-side. Never changed once issued.",
  "invoice.line":
    "5.3: mirrored by invoiceLineSchema (invoice/invoice.ts) as the lines of invoiceSchema, returned inside the invoice and never alone.",
  "payment.connected_account":
    "5.2 (F103): a brand's or charity's connected account. Composed into payoutAccountSchema (billing/payouts.ts) as a state and the bank's last4; the provider ref and flags stay server-side.",
  "payment.disbursement":
    "5.2.b: one approved statement's transfer and payout, written by apps/worker's settlement-disburse. Mirrored by staffDisbursementSchema and summarised by statementPayoutSchema (billing/payouts.ts); provider refs and request times stay server-side. 5.2.c added payout_checked_at (staffDisbursementSchema.checkedAt), when the processor was last asked about the payout.",
  "feed.demotion":
    "TASKS.md 7.7.a, this pass's own ticket. POST /api/feed/:campaignId/not-interested writes a row here but returns only `{ok: true}` (feed.controller.ts) -- the row itself (which campaigns a viewer demoted) is a ranking input read back through FeedItem.why, never returned as a list.",
};

const TABLES = replayMigrations();

describe("the migrations parser", () => {
  // If the parser silently returned nothing, every drift test below would
  // pass by comparing two empty sets — the failure mode this whole file
  // exists to stop, reproduced inside the check itself.
  it("found the catalogue tables", () => {
    for (const mapping of MAPPINGS) {
      expect(TABLES.get(mapping.table)?.size ?? 0).toBeGreaterThan(3);
    }
  });

  it("applied DROP COLUMN, not just CREATE TABLE", () => {
    // `store.listings.district` is created in 0004 and dropped in 0009.
    // If this fails, the parser is reading declarations rather than state.
    expect(TABLES.get("store.listings")?.has("district")).toBe(false);
    expect(TABLES.get("store.merchant_location")?.has("district")).toBe(true);
  });

  it("applied ADD COLUMN", () => {
    expect(TABLES.get("voucher.vouchers")?.has("location_id")).toBe(true);
  });
});

describe.each(MAPPINGS)("$name against $table", (mapping) => {
  const fields = objectShapeKeys(mapping.schema);
  const columns = TABLES.get(mapping.table);

  it("has a column for every contract field", () => {
    expect(fields, `${mapping.name} is not an object schema`).toBeDefined();
    expect(columns, `${mapping.table} is not in the migrations`).toBeDefined();

    const unstored = (fields ?? [])
      .filter((field) => mapping.fieldsWithNoColumn[field] === undefined)
      .filter((field) => mapping.fieldsAwaitingStorage[field] === undefined)
      .filter((field) => columns?.has(snakeCase(field)) !== true);

    // A contract field with nowhere to be stored. Add the column in
    // packages/db/migrations, or record why it has none in this file's
    // `fieldsWithNoColumn` — the exemption needs a sentence, not a pass.
    expect(unstored).toStrictEqual([]);
  });

  it("has a contract field for every column", () => {
    const produced = new Set((fields ?? []).map(snakeCase));
    const orphans = [...(columns ?? [])]
      .filter((column) => !produced.has(column))
      .filter((column) => mapping.columnsWithNoField[column] === undefined);

    // A column nothing in the contract writes. Usually a field that was
    // renamed or removed and left its storage behind.
    expect(orphans).toStrictEqual([]);
  });
});

/**
 * The gaps, enumerated. Not a failure — a ledger.
 *
 * `pnpm verify` stays green with these outstanding, which is the only way a
 * gate like this can be adopted at all: one that went red on every existing
 * gap would be turned off the day it landed. What it must not do is let a
 * gap become invisible, so the exact set is pinned here. A new one fails
 * this test until somebody writes it down, and closing one fails it until
 * somebody removes the line.
 */
describe("known storage gaps", () => {
  it("are exactly the ones on record", () => {
    const gaps = MAPPINGS.flatMap((mapping) =>
      Object.keys(mapping.fieldsAwaitingStorage).map((field) => `${mapping.name}.${field}`),
    ).sort();

    // Both former gaps are closed by YT-0101's migration: `chapters` and
    // `videoSource` now have storage as relations. The list is empty, and
    // that is the state it should stay in — a new entry here needs a
    // deliberate edit and a ticket, not a quiet append.
    expect(gaps).toStrictEqual([]);
  });
});

/**
 * YT-0555's second criterion: every migrated table is accounted for on
 * exactly one side of `MAPPINGS` / `TABLES_WITH_NO_MAPPING`, checked in both
 * directions. This is what makes the gate fail when a mapped SCHEMA goes
 * missing, not only when a mapped FIELD does — a new module landing with
 * tables and no entry anywhere fails here immediately, the same day, in the
 * package where it was added. Before YT-0555 this is exactly how the whole
 * business module went unmapped without the suite ever going red.
 */
describe("table coverage", () => {
  it("every migrated table is mapped or has a written reason for why not", () => {
    const mappedTables = new Set(MAPPINGS.map((mapping) => mapping.table));

    const uncovered = [...TABLES.keys()]
      .filter((table) => !mappedTables.has(table))
      .filter((table) => TABLES_WITH_NO_MAPPING[table] === undefined);

    // A table with no MAPPINGS row and no entry in TABLES_WITH_NO_MAPPING.
    // Map it, or write down why it has no contract, in this file.
    expect(uncovered).toStrictEqual([]);
  });

  it("TABLES_WITH_NO_MAPPING carries no stale entry", () => {
    const mappedTables = new Set(MAPPINGS.map((mapping) => mapping.table));
    const tableNames = new Set(TABLES.keys());

    const stale = Object.keys(TABLES_WITH_NO_MAPPING).filter(
      (table) => mappedTables.has(table) || !tableNames.has(table),
    );

    // Either the table gained a MAPPINGS row and this line was not removed,
    // or the table no longer exists in the migrations at all. Both mean the
    // reason on file no longer describes anything real.
    expect(stale).toStrictEqual([]);
  });
});
