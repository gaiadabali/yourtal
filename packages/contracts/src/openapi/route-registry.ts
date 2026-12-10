import {
  HEALTH_ROUTE_DEFINITIONS,
  ME_ROUTE_DEFINITIONS,
  WALLET_ROUTE_DEFINITIONS,
  CHECKOUT_ROUTE_DEFINITIONS,
  DEV_CLOCK_ROUTE_DEFINITIONS,
  DEV_INBOX_ROUTE_DEFINITIONS,
} from "./route-registry.a";
import {
  CAMPAIGN_ROUTE_DEFINITIONS,
  CHANNEL_ROUTE_DEFINITIONS,
  WATCH_ROUTE_DEFINITIONS,
} from "./route-registry.b";
import {
  BUSINESS_ROUTE_DEFINITIONS,
  DEVICE_ROUTE_DEFINITIONS,
  STUDIO_ROUTE_DEFINITIONS,
} from "./route-registry.c";
import { STUDIO_MEDIA_ROUTE_DEFINITIONS } from "./route-registry.c-media";
import { QUIZ_RETRY_ROUTE_DEFINITIONS } from "./route-registry.b-quiz-retry";
import { REWARD_ROUTE_DEFINITIONS } from "./route-registry.c-reward";
import { DEMO_MONEY_ROUTE_DEFINITIONS } from "./route-registry.c-demo-money";
import { HANDOVER_ROUTE_DEFINITIONS } from "./route-registry.c-handovers";
import { AVATAR_INBOX_ROUTE_DEFINITIONS } from "./route-registry.c-avatar-inbox";
import { STUDIO_OUTLET_ROUTE_DEFINITIONS } from "./route-registry.c-studio-outlets";
import { OUTLET_SETTLEMENT_ROUTE_DEFINITIONS } from "./route-registry.c-outlet-settlements";
import { LEVELS_ROUTE_DEFINITIONS } from "./route-registry.c-levels";
import { OFFERS_ROUTE_DEFINITIONS } from "./route-registry.c-offers";
import { BOOST_ROUTE_DEFINITIONS } from "./route-registry.c-boost";
import { BILLING_CARD_ROUTE_DEFINITIONS } from "./route-registry.c-billing";
import { INVOICE_ROUTE_DEFINITIONS } from "./route-registry.c-invoices";
import { CHARITY_ROUTE_DEFINITIONS } from "./route-registry.c-charity";
import { PAYOUT_ROUTE_DEFINITIONS } from "./route-registry.c-payouts";
import { AUCTION_ROUTE_DEFINITIONS } from "./route-registry.a-auction";
import {
  OIDC_INTERACTION_ROUTE_DEFINITIONS,
  OIDC_TRANSFER_ROUTE_DEFINITIONS,
} from "./route-registry.a-oidc";
import { SIGN_IN_METHOD_ROUTE_DEFINITIONS } from "./route-registry.a-auth";
import {
  SPAMBANK_MACHINE_ROUTE_DEFINITIONS,
  SPAMBANK_ME_ROUTE_DEFINITIONS,
} from "./route-registry.a-spambank";
import { SPAMBANK_INGEST_ROUTE_DEFINITIONS } from "./route-registry.a-spambank-ingest";
import { AVATAR_ROUTE_DEFINITIONS } from "./route-registry.a-avatar";
import { SPAMBANK_STAFF_ROUTE_DEFINITIONS } from "./route-registry.a-spambank-staff";
import { SPAMBANK_REACH_ROUTE_DEFINITIONS } from "./route-registry.a-spambank-reach";
import { COUNTER_ROUTE_DEFINITIONS } from "./route-registry.c-counter";
import { DEVELOPERS_ROUTE_DEFINITIONS } from "./route-registry.c-developers";
import { PARTNERS_ROUTE_DEFINITIONS } from "./route-registry.c-partners";
import { STAFF_ROUTE_DEFINITIONS } from "./route-registry.c-staff";
import { STAFF_BUSINESSES_ROUTE_DEFINITIONS } from "./route-registry.c-staff-businesses";
import { STAFF_MODERATION_ROUTE_DEFINITIONS } from "./route-registry.c-staff-moderation";
import {
  STAFF_USERS_ROUTE_DEFINITIONS,
  STAFF_DISPUTES_ROUTE_DEFINITIONS,
} from "./route-registry.c-staff-users";
import { STAFF_ECONOMY_ROUTE_DEFINITIONS } from "./route-registry.c-staff-economy";
import { STAFF_RISK_ROUTE_DEFINITIONS } from "./route-registry.c-staff-risk";
import { STAFF_SETTLEMENT_ROUTE_DEFINITIONS } from "./route-registry.c-staff-settlement";
import { STAFF_OPS_ROUTE_DEFINITIONS } from "./route-registry.c-staff-ops";
import { buildPathsFrom, type RouteDefinition } from "./route-registry-shared";

/**
 * The route inventory behind `paths` in the generated document. YT-0552.
 *
 * 1.3.a split the route inventory into one file per area —
 * `route-registry.a.ts` (Area A), `route-registry.b.ts` (Area B),
 * `route-registry.c.ts` (Area C) — so a phase session only ever edits its own
 * area's file when it adds a route. This file concatenates them back into
 * one `paths` object; it is the only file that needs to know all three exist.
 * `route-registry-shared.ts` carries the `RouteDefinition` shape and the
 * OpenAPI-assembly helpers all three areas' files build on, and stays free
 * of any one area's routes so it never becomes a fourth thing everyone edits.
 *
 * `route-drift.test.ts` reads `apps/api`'s controllers from source (the same
 * trick `openapi.test.ts` uses to compare against the checked-in document)
 * and fails if a live route and an entry here disagree on method+path, in
 * either direction, scanning the whole of `apps/api/src` rather than a
 * hard-coded list of module directories — so a new module under any area's
 * own controller directory is picked up with no edit to that test file.
 *
 * Nothing (yet) checks that the SCHEMA below still matches the DTO or
 * use-case return type it was transcribed from. That drift is real and
 * unguarded — flagged here rather than silently assumed away.
 */
export {
  HEALTH_ROUTE_DEFINITIONS,
  ME_ROUTE_DEFINITIONS,
  WALLET_ROUTE_DEFINITIONS,
  CHECKOUT_ROUTE_DEFINITIONS,
  DEV_CLOCK_ROUTE_DEFINITIONS,
  DEV_INBOX_ROUTE_DEFINITIONS,
  CAMPAIGN_ROUTE_DEFINITIONS,
  CHANNEL_ROUTE_DEFINITIONS,
  WATCH_ROUTE_DEFINITIONS,
  BUSINESS_ROUTE_DEFINITIONS,
  DEVICE_ROUTE_DEFINITIONS,
  STUDIO_ROUTE_DEFINITIONS,
  STUDIO_MEDIA_ROUTE_DEFINITIONS,
  COUNTER_ROUTE_DEFINITIONS,
  DEVELOPERS_ROUTE_DEFINITIONS,
  PARTNERS_ROUTE_DEFINITIONS,
  STAFF_ROUTE_DEFINITIONS,
  STAFF_BUSINESSES_ROUTE_DEFINITIONS,
  STAFF_MODERATION_ROUTE_DEFINITIONS,
  STAFF_USERS_ROUTE_DEFINITIONS,
  STAFF_DISPUTES_ROUTE_DEFINITIONS,
  STAFF_ECONOMY_ROUTE_DEFINITIONS,
  STAFF_RISK_ROUTE_DEFINITIONS,
  STAFF_SETTLEMENT_ROUTE_DEFINITIONS,
  STAFF_OPS_ROUTE_DEFINITIONS,
  SIGN_IN_METHOD_ROUTE_DEFINITIONS,
};
// `export *` is banned (docs/13b section 5) — named re-exports only, and only
// the pieces something outside this file's own siblings actually needs.
export type { RouteDefinition } from "./route-registry-shared";

/** Every area's routes, concatenated. What `route-drift.test.ts` compares live routes against. */
export const ALL_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  ...HEALTH_ROUTE_DEFINITIONS,
  ...ME_ROUTE_DEFINITIONS,
  ...WALLET_ROUTE_DEFINITIONS,
  ...CHECKOUT_ROUTE_DEFINITIONS,
  ...DEV_CLOCK_ROUTE_DEFINITIONS,
  ...DEV_INBOX_ROUTE_DEFINITIONS,
  ...CAMPAIGN_ROUTE_DEFINITIONS,
  ...CHANNEL_ROUTE_DEFINITIONS,
  ...WATCH_ROUTE_DEFINITIONS,
  ...QUIZ_RETRY_ROUTE_DEFINITIONS,
  ...REWARD_ROUTE_DEFINITIONS,
  ...DEMO_MONEY_ROUTE_DEFINITIONS,
  ...HANDOVER_ROUTE_DEFINITIONS,
  ...AVATAR_INBOX_ROUTE_DEFINITIONS,
  ...STUDIO_OUTLET_ROUTE_DEFINITIONS,
  ...OUTLET_SETTLEMENT_ROUTE_DEFINITIONS,
  ...LEVELS_ROUTE_DEFINITIONS,
  ...OFFERS_ROUTE_DEFINITIONS,
  ...BUSINESS_ROUTE_DEFINITIONS,
  ...DEVICE_ROUTE_DEFINITIONS,
  ...STUDIO_ROUTE_DEFINITIONS,
  ...STUDIO_MEDIA_ROUTE_DEFINITIONS,
  ...BOOST_ROUTE_DEFINITIONS,
  ...BILLING_CARD_ROUTE_DEFINITIONS,
  ...INVOICE_ROUTE_DEFINITIONS,
  ...CHARITY_ROUTE_DEFINITIONS,
  ...PAYOUT_ROUTE_DEFINITIONS,
  ...AUCTION_ROUTE_DEFINITIONS,
  ...OIDC_INTERACTION_ROUTE_DEFINITIONS,
  ...OIDC_TRANSFER_ROUTE_DEFINITIONS,
  ...COUNTER_ROUTE_DEFINITIONS,
  ...DEVELOPERS_ROUTE_DEFINITIONS,
  ...PARTNERS_ROUTE_DEFINITIONS,
  ...STAFF_ROUTE_DEFINITIONS,
  ...STAFF_BUSINESSES_ROUTE_DEFINITIONS,
  ...STAFF_MODERATION_ROUTE_DEFINITIONS,
  ...STAFF_USERS_ROUTE_DEFINITIONS,
  ...STAFF_DISPUTES_ROUTE_DEFINITIONS,
  ...STAFF_ECONOMY_ROUTE_DEFINITIONS,
  ...STAFF_RISK_ROUTE_DEFINITIONS,
  ...STAFF_SETTLEMENT_ROUTE_DEFINITIONS,
  ...STAFF_OPS_ROUTE_DEFINITIONS,
  ...SIGN_IN_METHOD_ROUTE_DEFINITIONS,
  ...SPAMBANK_ME_ROUTE_DEFINITIONS,
  ...SPAMBANK_MACHINE_ROUTE_DEFINITIONS,
  ...SPAMBANK_INGEST_ROUTE_DEFINITIONS,
  ...SPAMBANK_STAFF_ROUTE_DEFINITIONS,
  ...SPAMBANK_REACH_ROUTE_DEFINITIONS,
  ...AVATAR_ROUTE_DEFINITIONS,
];

/** Builds the `paths` object `build-document.ts` embeds in the document. */
export function buildPaths(): Record<string, Record<string, unknown>> {
  return buildPathsFrom(ALL_ROUTE_DEFINITIONS);
}
