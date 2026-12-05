import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_ROUTE_DEFINITIONS } from "./route-registry";

/**
 * The contracts ↔ live-routes drift gate. YT-0552, reworked by 1.3.a.
 *
 * ## Why it lives in `packages/contracts` and not in `apps/api`
 *
 * Same reasoning as `db-drift/schema-drift.test.ts`: the check belongs where
 * the artifact it protects is checked in, so it runs and fails in the same
 * command as the change that broke it. Reading `apps/api`'s controllers from
 * disk creates no package dependency — the same trick `openapi.test.ts` uses
 * against the checked-in JSON document, and `authorized-routes.test.ts` /
 * `mutating-routes.test.ts` use against `apps/api`'s own controllers.
 *
 * ## What it does and does not catch
 *
 * It compares METHOD + PATH only: every `@Get`/`@Post`/`@Put`/`@Patch`/
 * `@Delete` handler found anywhere under `apps/api/src` (any `*.controller.ts`
 * file), against every entry across `route-registry.{a,b,c}.ts`
 * (`ALL_ROUTE_DEFINITIONS`, from `route-registry.ts`). A route in one list
 * with no counterpart in the other fails the build, in both directions — a
 * new endpoint that ships without a contract entry, and a contract entry for
 * a route that was renamed or removed, are the same class of drift and get
 * the same failure.
 *
 * It does NOT verify that a route's documented request/response SCHEMA still
 * matches the DTO or use-case it was transcribed from — `route-registry-
 * shared.ts`'s file header names that as a known, unguarded gap.
 *
 * ## Why this scans the whole tree instead of a hard-coded module list
 *
 * `route-registry.ts` used to be one file with one `RouteDefinition` array
 * per module (business, campaign, watch, health), and this test had one
 * `describe` block per module: a hard-coded source directory, a hard-coded
 * "declares exactly N routes" count, and its own missing/stale check. That
 * meant every phase session standing up a new module (auth, identity,
 * checkout, wallet, studio, store, staff, ...) had to add a new block here —
 * a file every area's phase session would touch, exactly the collision 1.3
 * exists to design out.
 *
 * Instead this file discovers live routes from `apps/api/src` as a whole and
 * diffs that single set against the single concatenated `declared` set —
 * true module-count independence. A route this package has deliberately not
 * given a contract entry yet (a separate in-flight stream with its own
 * contract question) is named in `KNOWN_OUT_OF_SCOPE` below, same convention
 * as `schema-drift.test.ts`'s "known storage gaps": an exemption is a
 * decision someone can see, not an absence nobody notices. Adding a new
 * module with routes that ARE ready for a contract needs no edit here at
 * all — only a new entry in that area's own `route-registry.<letter>.ts`.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const apiSrc = path.join(repoRoot, "apps", "api", "src");

const ROUTE_VERB = /^\s*@(Get|Post|Put|Patch|Delete)\(([^)]*)\)/;
const CONTROLLER_PREFIX = /^\s*@Controller\(([^)]*)\)/;

interface LiveRoute {
  readonly method: string;
  readonly path: string;
  readonly file: string;
  readonly line: number;
}

function controllerFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...controllerFiles(full));
    else if (entry.name.endsWith(".controller.ts")) found.push(full);
  }
  return found;
}

/** Strips the quotes off a decorator's single string-literal argument, if that is all it is. */
function stringArg(raw: string): string | undefined {
  const trimmed = raw.trim();
  const match = /^["'`]([^"'`]*)["'`]$/.exec(trimmed);
  return match?.[1];
}

/** `:tenantId` (Nest/Express param syntax) -> `{tenantId}` (OpenAPI param syntax). */
function toOpenApiPath(nestPath: string): string {
  return nestPath.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, "{$1}");
}

function joinPaths(prefix: string, suffix: string | undefined): string {
  const parts = [prefix, suffix ?? ""].filter((part) => part.length > 0);
  return `/${parts.join("/").replace(/\/+/g, "/").replace(/^\/+/, "")}`;
}

/**
 * Every live route, read straight from the controllers' decorators.
 *
 * `@Controller("api/:tenantId/business")` with no argument on `@Get()` means
 * the controller prefix IS the route; `@Post("invite")` appends a segment.
 * Both forms are used across this API's controllers.
 */
function liveRoutes(dir: string): LiveRoute[] {
  const found: LiveRoute[] = [];

  for (const file of controllerFiles(dir)) {
    const lines = readFileSync(file, "utf8").split("\n");
    let controllerPath: string | undefined;

    lines.forEach((line, index) => {
      const controllerMatch = CONTROLLER_PREFIX.exec(line);
      if (controllerMatch?.[1] !== undefined) {
        controllerPath = stringArg(controllerMatch[1]);
        return;
      }

      const routeMatch = ROUTE_VERB.exec(line);
      const verb = routeMatch?.[1];
      if (verb === undefined || controllerPath === undefined) return;

      const subPath = routeMatch?.[2] !== undefined ? stringArg(routeMatch[2]) : undefined;
      found.push({
        method: verb.toLowerCase(),
        path: toOpenApiPath(joinPaths(controllerPath, subPath)),
        file: path.relative(apiSrc, file).replace(/\\/g, "/"),
        line: index + 1,
      });
    });
  }

  return found;
}

function key(route: { method: string; path: string }): string {
  return `${route.method.toUpperCase()} ${route.path}`;
}

/**
 * Every live route this package has deliberately not given a contract entry
 * yet, each with a reason (same convention as `schema-drift.test.ts`'s
 * `NOT_PUBLISHED` and "known storage gaps"). A route belongs here only while
 * its own ticket is genuinely still open — once a module gets a
 * `route-registry.<letter>.ts` entry, its lines come out of this ledger in
 * the same commit.
 */
const KNOWN_OUT_OF_SCOPE: Readonly<Record<string, string>> = {
  "GET /api/internal/hls-auth":
    "2.1.c: nginx's auth_request target for signed HLS URLs, blocked on the public vhost, so not a published contract.",
  "POST /api/internal/studio/media/{assetId}/ready":
    "7.2.b: apps/worker's transcode-complete callback, HMAC-signed and blocked on the public vhost the same way hls-auth is, so not a published contract.",
  "GET /api/auth/demo-sign-in":
    "Staging test kit: the seeded demo people the sign-in page offers; 404 off staging, so not a published contract.",
  "POST /api/auth/demo-sign-in":
    "Staging test kit: password-less sign-in as a seeded demo person; 404 off staging, so not a published contract.",
  "POST /api/dev/demo/reset":
    "13.1.a: the staff console's demo-reset button, 404 in production, so not a published contract. It only enqueues the worker's demo-reset job.",
  "POST /api/watch/sessions/{sessionId}/checkpoints/{checkpointIndex}":
    "CheckpointModule — 5.2, a separate in-flight stream from watch.controller.ts's routes. Its response carries a PresentedQuestion (no answer key), a signed single-use token, and the one checkpoint time being asked for — deliberately not a published contract yet: publishing the shape invites a client to expect the whole schedule alongside it, which is exactly the predictability the PRF in watch-checkpoint-token.ts exists to deny. It gets a contract when the player consumes it (Phase 6, 6.4.b).",
  "POST /api/watch/sessions/{sessionId}/checkpoints/{checkpointIndex}/answer":
    "Same stream as the route above. Scores server-side and writes campaign.question_response; not yet a published contract for the same reason.",

  // StoreModule -- YT-0130/YT-0131/YT-0132 backend halves, the first pass of
  // the store module (previously 0 of 10 tasks, no module at all). Same
  // convention as campaign/watch above: out of THIS gate's scope rather than
  // undocumented, because a full route-registry entry needs the same
  // Zod-schema-to-OpenAPI transcription business.ts's schema-registry does,
  // which is a separate piece of work from standing the module up.
  "GET /api/store/listings": "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "GET /api/store/listings/{listingId}":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "POST /api/{tenantId}/store/listings":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "GET /api/{tenantId}/store/listings":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "GET /api/{tenantId}/store/listings/{listingId}":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "PATCH /api/{tenantId}/store/listings/{listingId}":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "POST /api/{tenantId}/store/listings/{listingId}/settlement-value":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "GET /api/{tenantId}/store/listings/{listingId}/price-revisions":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "POST /api/{tenantId}/store/listings/{listingId}/pause":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "POST /api/{tenantId}/store/listings/{listingId}/resume":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "POST /api/{tenantId}/store/listings/{listingId}/retire":
    "StoreModule -- YT-0130/YT-0131/YT-0132, this pass's own ticket.",
  "POST /api/{tenantId}/store/listings/{listingId}/settlement-decrease-requests":
    "SettlementDecreaseController -- YT-0575, the two-person-approval workflow YT-0574's fix made necessary. Same StoreModule scope as the rest of this ledger's store entries.",
  "POST /api/{tenantId}/store/listings/{listingId}/settlement-decrease-requests/{requestId}/approve":
    "SettlementDecreaseController -- YT-0575, the two-person-approval workflow YT-0574's fix made necessary. Same StoreModule scope as the rest of this ledger's store entries.",
  "GET /api/{tenantId}/store/settlement-decreases":
    "SettlementDecreaseListController -- TASKS.md 7.4.g, this pass's own ticket.",

  // StoreLocationController -- TASKS.md 7.4.a, this pass's own ticket. Same
  // "stand the module up first, transcribe the contract later" reasoning as
  // every other StoreModule entry above.
  "POST /api/{tenantId}/store/locations": "StoreModule -- TASKS.md 7.4.a, this pass's own ticket.",
  "GET /api/{tenantId}/store/locations": "StoreModule -- TASKS.md 7.4.a, this pass's own ticket.",
  "GET /api/{tenantId}/store/locations/{locationId}":
    "StoreModule -- TASKS.md 7.4.a, this pass's own ticket.",
  "PATCH /api/{tenantId}/store/locations/{locationId}":
    "StoreModule -- TASKS.md 7.4.a, this pass's own ticket.",
  "DELETE /api/{tenantId}/store/locations/{locationId}":
    "StoreModule -- TASKS.md 7.4.a, this pass's own ticket.",

  // VoucherBatchRequestController -- TASKS.md 7.4.c. Only the request row;
  // approval and the mint through 4.5 are 9.2.c (staff console, not built).
  "POST /api/{tenantId}/store/voucher-batch-requests":
    "StoreModule -- TASKS.md 7.4.c, this pass's own ticket.",
  "GET /api/{tenantId}/store/voucher-batch-requests":
    "StoreModule -- TASKS.md 7.4.c, this pass's own ticket.",
  "GET /api/{tenantId}/store/voucher-batch-requests/{requestId}":
    "StoreModule -- TASKS.md 7.4.c, this pass's own ticket.",

  // StoreListingImageController -- 13.3.v: a presigned PUT for a listing's picture. Same
  // "StoreModule routes wait for their contract" reasoning as every entry above.
  "POST /api/{tenantId}/store/listing-images/upload-url":
    "StoreModule -- 13.3.v, the Studio listing form's picture upload.",

  // BillingModule -- TASKS.md 7.5, this pass's own ticket. Statements and
  // their dispute route needed 10.1 and are now 10.6.b (F40) -- not this
  // controller at all.
  "GET /api/{tenantId}/studio/billing/purchases/quote":
    "BillingModule -- TASKS.md 7.5.a, this pass's own ticket.",
  "POST /api/{tenantId}/studio/billing/purchases":
    "BillingModule -- TASKS.md 7.5.a, this pass's own ticket.",
  "GET /api/{tenantId}/studio/billing/balance":
    "BillingModule -- TASKS.md 7.5.b, this pass's own ticket.",
  "GET /api/{tenantId}/studio/billing/campaigns/{campaignId}/spend":
    "BillingModule -- TASKS.md 7.5.b, this pass's own ticket.",

  // BillingModule's statements -- TASKS.md 10.1.b/10.6.b, this pass's own
  // ticket, landing exactly where the note above said they would.
  "GET /api/{tenantId}/studio/billing/statements":
    "BillingModule -- TASKS.md 10.1.b/10.6.b, this pass's own ticket.",
  "POST /api/{tenantId}/studio/billing/statements/{id}/dispute":
    "BillingModule -- TASKS.md 10.6.b, this pass's own ticket.",

  // ProofModule -- TASKS.md 10.3.b, this pass's own ticket. A single public,
  // no-auth GET (F11); the same "stand the route up first, transcribe the
  // contract later" deferral every other fresh module above uses.
  "GET /api/proof/roots": "ProofModule -- TASKS.md 10.3.b, this pass's own ticket.",

  // ReportsModule -- TASKS.md 7.6, this pass's own ticket.
  "GET /api/{tenantId}/studio/reports/campaigns/{campaignId}":
    "ReportsModule -- TASKS.md 7.6.a, this pass's own ticket.",
  "GET /api/{tenantId}/studio/reports/brand":
    "ReportsModule -- retry-aware roll-up over a business's campaigns; shape in report/campaign-report.ts (BrandReport).",
  "GET /api/{tenantId}/studio/reports/vouchers":
    "ReportsModule -- TASKS.md 13.10, alongside the campaign report above; shape in report/voucher-status-report.ts.",

  // AuthModule -- YT-0540. No `:tenantId`, matching create-business's own
  // out-of-scope entry pattern: these are account-level, not business-level.
  // Not given a full route-registry entry for the same reason StoreModule
  // isn't: a request/response transcription is separate work from standing
  // the module up, and none of these responses are stable yet in the sense
  // route-registry.ts asserts (auth.service.test.ts is this ticket's
  // verification instead).
  "POST /api/auth/register": "AuthModule -- YT-0540, a separate in-flight stream.",
  "POST /api/auth/login": "AuthModule -- YT-0540, a separate in-flight stream.",
  "POST /api/auth/logout": "AuthModule -- YT-0540, a separate in-flight stream.",
  "POST /api/auth/password/change": "AuthModule -- YT-0540, a separate in-flight stream.",
  "POST /api/auth/password/reset/request": "AuthModule -- YT-0540, a separate in-flight stream.",
  "POST /api/auth/password/reset/confirm": "AuthModule -- YT-0540, a separate in-flight stream.",
  "POST /api/auth/email/verify/request": "AuthModule -- YT-0540, a separate in-flight stream.",
  "POST /api/auth/email/verify/confirm": "AuthModule -- YT-0540, a separate in-flight stream.",

  // MeModule -- TASKS.md 5.4/5.5, this pass's own ticket. Same reasoning as
  // StoreModule/AuthModule above: a full request/response transcription is
  // separate work from standing the module up, and these endpoints' own
  // e2e/unit suites (me.controller.e2e.test.ts, streak.service.test.ts)
  // are this ticket's verification instead.
  "GET /api/me/consents": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "POST /api/me/consents": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  // god/TASKS.md 9.1: same reasoning as /api/me/consents above; god-consent.e2e.test.ts verifies them.
  "GET /api/me/god-consent": "MeModule -- god/TASKS.md 9.1.b, same as /api/me/consents.",
  "POST /api/me/god-consent": "MeModule -- god/TASKS.md 9.1.b, same as /api/me/consents.",
  "POST /api/me/god-consent/withdraw": "MeModule -- god/TASKS.md 9.1.f, same as /api/me/consents.",
  "GET /api/me/interests": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "PUT /api/me/interests": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "GET /api/me/follows": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "PUT /api/me/follows/{businessId}": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "DELETE /api/me/follows/{businessId}": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "GET /api/me/follows/candidates":
    "MeModule -- TASKS.md 6.2.b, same reasoning as the other /me/follows routes above.",
  "GET /api/me/saves": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "PUT /api/me/saves/{campaignId}": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "DELETE /api/me/saves/{campaignId}": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "GET /api/me/sessions": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "GET /api/me/streak": "MeModule -- TASKS.md 5.5, this pass's own ticket.",
  "GET /api/me/notifications": "MeModule -- TASKS.md 5.5, this pass's own ticket.",
  "PATCH /api/me/notifications/{id}/read": "MeModule -- TASKS.md 5.5, this pass's own ticket.",
  "GET /api/me/notifications/preferences": "MeModule -- TASKS.md 5.5, this pass's own ticket.",
  "PUT /api/me/notifications/preferences/{category}":
    "MeModule -- TASKS.md 5.5, this pass's own ticket.",
  "DELETE /api/me": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "GET /api/me/data-export": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "POST /api/me/linked-apps/code": "MeModule -- TASKS.md 5.4, this pass's own ticket.",
  "GET /api/me/linked-apps": "MeModule -- TASKS.md 14.3.c, same convention as the code route.",
  "DELETE /api/me/linked-apps/{linkId}":
    "MeModule -- TASKS.md 14.3.c, same convention as the code route.",
  "GET /api/me/connected-apps":
    "MeModule -- group 3.7 Y3; the shapes live in contracts/src/me/connected-app.ts.",
  "DELETE /api/me/connected-apps/{app}":
    "MeModule -- group 3.7 Y3, same convention as the list route.",
  "GET /api/me/settings/autoplay": "MeModule -- TASKS.md 6.7.a, this pass's own ticket.",
  "PUT /api/me/settings/autoplay": "MeModule -- TASKS.md 6.7.a, this pass's own ticket.",
  "GET /api/me/settings/theme": "MeModule -- TASKS.md 13.16.a, same convention as autoplay.",
  "PUT /api/me/settings/theme": "MeModule -- TASKS.md 13.16.a, same convention as autoplay.",
  "GET /api/me/settings/area": "MeModule -- F116 (group 1.6.g), same convention as autoplay.",
  "PUT /api/me/settings/area": "MeModule -- F116 (group 1.6.g), same convention as autoplay.",
  "DELETE /api/me/settings/area": "MeModule -- F116 (group 1.6.g), same convention as autoplay.",

  // AreasModule -- F116 (group 1.6.f): the fixed area list. Public reference
  // data read from a static file; areas.controller.ts's tests are the check.
  "GET /api/areas": "AreasModule -- F116, same convention as every module above.",
  "GET /api/areas/states/{code}": "AreasModule -- F116, same convention as every module above.",
  "GET /api/areas/summaries": "AreasModule -- F116, same convention as every module above.",

  // FeedModule -- TASKS.md 7.7, this pass's own ticket. Same "stand the
  // module up first, transcribe the contract later" reasoning as every
  // other module above -- feed.controller.e2e.test.ts and ranking.test.ts
  // are this ticket's verification instead.
  "GET /api/feed": "FeedModule -- TASKS.md 7.7.a, this pass's own ticket.",
  "GET /api/search": "FeedModule -- TASKS.md 7.7.c, this pass's own ticket.",
  "POST /api/feed/{campaignId}/not-interested":
    "FeedModule -- TASKS.md 7.7.a, this pass's own ticket.",
};

describe("apps/api route inventory vs route-registry.{a,b,c}.ts", () => {
  const live = liveRoutes(apiSrc);
  const declared = ALL_ROUTE_DEFINITIONS;
  const declaredKeys = new Set(declared.map(key));
  const outOfScopeKeys = new Set(Object.keys(KNOWN_OUT_OF_SCOPE));

  it("finds live routes at all", () => {
    // Guards the guard: a moved directory or a decorator rename would
    // otherwise make every assertion below pass over an empty list.
    expect(live.length).toBeGreaterThan(0);
  });

  it("has no live route missing from a route-registry file or the known-out-of-scope ledger", () => {
    const missing = live
      .filter((route) => !declaredKeys.has(key(route)) && !outOfScopeKeys.has(key(route)))
      .map((route) => `${key(route)} (${route.file}:${String(route.line)})`);

    expect(
      missing,
      "These routes exist in apps/api with no entry in any of route-registry.{a,b,c}.ts and no " +
        "KNOWN_OUT_OF_SCOPE entry here. Add one to your area's route-registry.<letter>.ts file " +
        "(see route-registry-shared.ts's header for how request/response shapes are declared), " +
        "or add a ledger entry naming the ticket that still has to give it one.",
    ).toEqual([]);
  });

  it("has no route-registry entry for a route apps/api no longer serves", () => {
    const liveKeys = new Set(live.map(key));
    const stale = declared.filter((route) => !liveKeys.has(key(route))).map(key);

    expect(
      stale,
      "These entries in route-registry.{a,b,c}.ts do not match any live apps/api route. The " +
        "controller was renamed, moved, or removed — update or delete the entry in whichever " +
        "area's file declares it.",
    ).toEqual([]);
  });

  it("has no known-out-of-scope ledger entry that is stale or now declared", () => {
    const liveKeys = new Set(live.map(key));
    const staleLedger = [...outOfScopeKeys].filter((routeKey) => !liveKeys.has(routeKey));
    const nowDeclared = [...outOfScopeKeys].filter((routeKey) => declaredKeys.has(routeKey));

    expect(
      [
        ...staleLedger.map((routeKey) => `${routeKey}: no longer live — remove this ledger entry`),
        ...nowDeclared.map(
          (routeKey) => `${routeKey}: already in a route-registry file — remove this ledger entry`,
        ),
      ],
      "KNOWN_OUT_OF_SCOPE has entries that no longer describe a real gap.",
    ).toEqual([]);
  });
});
