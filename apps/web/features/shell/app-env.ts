/**
 * Server-side only. Static public pages read this at build time, so a staging
 * artifact must be built with `APP_ENV=staging` as well as run with it.
 */
export function isStaging(): boolean {
  return process.env["APP_ENV"] === "staging";
}

/**
 * Whether to draw the visible staging banner. Cosmetic only: `isStaging()` still
 * drives noindex, demo sign-in, the review page and the rest. Unset keeps the
 * banner on; `STAGING_BANNER=off|0|false` hides it (and its `--staging-banner-h`
 * offset). Read at request time by the root layout.
 */
export function showStagingBanner(): boolean {
  if (!isStaging()) return false;
  const v = (process.env["STAGING_BANNER"] ?? "").trim().toLowerCase();
  return v !== "off" && v !== "0" && v !== "false";
}
