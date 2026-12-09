/**
 * YORTI's site: the YourTal website's pages, the links an answer may carry, and the copy rules the website itself
 * is held to. Copied from yourtal-website@db406a1 (`src/lib/site.ts` for the URLs, `src/site.test.ts`
 * L61-101 for the copy rules); a change there is a change here.
 */

export const SITE_URL = "https://yourtal.gaiada.com";
export const MEMBER_URL = "https://member.yourtal.gaiada.com";
export const CONTACT_EMAIL = "hello@god.gaiada.com";
export const TRUST_URL = "https://god.gaiada.com/trust-and-privacy/";

/** Site pages: path -> title. Also the allow-list for a request's page path and the log's page field. */
export const PAGES: Readonly<Record<string, string>> = Object.freeze({
  "/": "Home",
  "/for-viewers/": "For members",
  "/for-businesses/": "For businesses",
  "/help/": "Help and FAQ",
  "/contact/": "Contact",
});

/** Member app pages an answer may link to, as full URLs. */
const MEMBER_LINKS: ReadonlySet<string> = new Set(
  ["/register", "/login", "/au/terms"].map((p) => `${MEMBER_URL}${p}`),
);

function sitePath(path: string): string | null {
  if (PAGES[path] !== undefined) return path;
  const withSlash = path.endsWith("/") ? path : `${path}/`;
  return PAGES[withSlash] !== undefined ? withSlash : null;
}

/**
 * The href to keep for a link in an answer, or null to drop it. Site pages come back as relative paths; the
 * member pages, the trust page and the contact mailto come back as they are. Everything else is dropped.
 */
export function allowedHref(href: string): string | null {
  const h = href.trim();
  if (h.toLowerCase() === `mailto:${CONTACT_EMAIL}`) return `mailto:${CONTACT_EMAIL}`;
  const noQuery = h.split(/[?#]/)[0] ?? "";
  if (MEMBER_LINKS.has(noQuery.replace(/\/$/, ""))) return noQuery.replace(/\/$/, "");
  if (noQuery === TRUST_URL || `${noQuery}/` === TRUST_URL) return TRUST_URL;
  if (h.startsWith("/") && !h.startsWith("//")) return sitePath(noQuery);
  const lower = noQuery.toLowerCase();
  if (lower === SITE_URL || lower.startsWith(`${SITE_URL}/`)) {
    return sitePath(noQuery.slice(SITE_URL.length) || "/");
  }
  return null;
}

/**
 * The website's copy rules (`site.test.ts` L61-101), as patterns that must never match: an answer that matches one
 * is withdrawn, and `copy-rules.test.ts` holds the facts, the prompt and the fixed lines to them.
 * Scale words, the other app's old name and em dashes are the engine's own rules (`core/output-rules.ts`).
 */
/**
 * Every banned phrase of more than one word, kept in one list so the output guard's held phrases (profile.ts)
 * can be checked against it: a phrase banned here but not held could show its first word before the answer is
 * withdrawn. The patterns in BANNED_COPY other than BANNED_PHRASE_RE are single words only (copy-rules.test.ts).
 */
export const BANNED_PHRASES: readonly string[] = Object.freeze([
  "under 18",
  "13 to 17",
  "aged 13",
  "demo data",
  "demo business",
  "demo campaign",
  "not launched",
  "coming soon",
  "coming later",
  "coming next",
  "on the way",
  "not yet",
]);

/** The phrases above, as whole words, with a space or a hyphen between them ("under-18"). */
export const BANNED_PHRASE_RE = new RegExp(
  String.raw`\b(?:${BANNED_PHRASES.map((p) => p.split(" ").join(String.raw`[\s-]+`)).join("|")})\b`,
  "i",
);

export const BANNED_COPY: readonly RegExp[] = Object.freeze([
  /indonesia|rupiah|\bIDR\b/i,
  /A\$/,
  /\b(?:teens?|teenagers?|minors?|guardians?|parents?|parental|under-?18)\b/i,
  /\bstaging\b|\bbeta\b/i,
  BANNED_PHRASE_RE,
]);

/** `$` amounts the site may show: the approved `$2` line only (`site.test.ts` L82-85). */
export const AMOUNT = /\$\s?\d+(?:[.,]\d+)*/g;
export const ALLOWED_AMOUNTS: ReadonlySet<string> = new Set(["$2"]);
