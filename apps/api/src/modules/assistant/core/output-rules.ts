/**
 * What an answer may not say, as pure functions over complete text (docs/32 §2.5). The streaming filter in
 * `guard-output.ts` decides WHEN text is complete enough to judge; this file decides WHAT is wrong with it.
 * Brand rules (copy bans, unbuilt topics, links) arrive through the profile; these are the brand-neutral ones.
 */

/* Figures: money, percentages and points amounts. Each becomes a key the facts must also contain. */

const MONEY_SYMBOL = /(?:\bAUD\s*)?\$\s?(\d[\d,]*(?:\.\d+)?)/gi;
const MONEY_WORD = /\b(\d[\d,]*(?:\.\d+)?)\s*(?:dollars?|bucks|AUD)\b/gi;
const CENTS = /\b(\d[\d,]*(?:\.\d+)?)\s*(?:cents?|c\b)/gi;
const PERCENT = /\b(\d+(?:\.\d+)?)\s*(?:%|per ?cent\b|percent\b)/gi;
const POINTS = /\b(\d[\d,]*)\s*(?:GOD\s+)?(?:points?|pts)\b/gi;

function num(raw: string): string {
  const n = Number(raw.replace(/,/g, ""));
  return Number.isFinite(n) ? String(n) : raw;
}

/** Every figure in `text`, as `$:n`, `c:n`, `%:n` or `pts:n`. */
export function findFigures(text: string): string[] {
  const out: string[] = [];
  const add = (re: RegExp, prefix: string): void => {
    for (const m of text.matchAll(re)) out.push(`${prefix}:${num(m[1] ?? "")}`);
  };
  add(MONEY_SYMBOL, "$");
  add(MONEY_WORD, "$");
  add(CENTS, "c");
  add(PERCENT, "%");
  add(POINTS, "pts");
  return out;
}

/** Large-number words are never sourced in an answer. */
export const SCALE_WORDS = /\b(?:billions?|trillions?|millions?)\b/i;

/* Promises */

const NEGATABLE = [/\b(?:guarantee[sd]?|guaranteeing)\b/gi, /\b(?:promise[sd]?|promising)\b/gi];
const ALWAYS = [
  /\byou(?:'ll|\s+will)\s+(?:definitely\s+|certainly\s+|always\s+|easily\s+)?(?:earn|make|get paid|win|be paid)\b/i,
  /\brisk[- ]?free\b/i,
  /\bget rich\b/i,
  /\bpassive income\b/i,
  /\bfree money\b/i,
  /\bnothing to lose\b/i,
  /\b100\s?%\s?(?:accurate|guaranteed|certain|sure|safe|of the time)\b/i,
];
const NEGATION =
  /\b(not|never|no|nothing|no one|nobody|cannot|can't|won't|don't|doesn't|isn't|aren't|without|nor|neither|impossible)\b|n't\b/i;

/** The first promise in `text`, or null. "No guarantee" and "can't promise" are honest, not promises. */
export function findPromise(text: string): string | null {
  for (const re of ALWAYS) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  for (const re of NEGATABLE) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      const at = m.index;
      const lineStart = text.lastIndexOf("\n", at - 1) + 1;
      if (NEGATION.test(text.slice(Math.max(lineStart, at - 50), at))) continue;
      return m[0];
    }
  }
  return null;
}

/**
 * Other GOD assistants by name, and the misspelt app name the sister sites ban. YORTI never speaks for
 * another app; a model that names one has wandered, so the answer is withdrawn. The only place in the module
 * that spells these, on purpose (isolation.test.ts allows this one file).
 */
export const FOREIGN_NAMES: readonly RegExp[] = [/\bsnapper\b/i, /SnapApp(?!s)/];

/* Text transforms */

export const LINK = /\[([^\]\n]{1,200})\]\(\s*([^)\s]{1,500})(?:\s+"[^"\n]*")?\s*\)/g;
export const IMAGE = /!\[[^\]\n]*\]\([^)\n]*\)/g;
export const TAG = /<\/?[a-zA-Z][^>\n]{0,300}>/g;
export const FENCE = /```[a-zA-Z0-9_-]*\n?/g;
export const HEADING = /^#{1,6}[ \t]+(.+)$/gm;
export const BARE_URL = /\b(?:https?:\/\/|www\.)[^\s<>()[\]{}"']+/gi;
/** A domain written without a scheme ("some-site.example/claim"). Not after @, a dot or a slash. */
export const BARE_DOMAIN =
  /(?<![@\w./-])(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|au|example|info|biz|xyz|app|dev|ai|me|online|site|shop|store|link|click|ly|gg|tv)(?![\w-])(?:\/[^\s<>()[\]{}"']*)?/gi;
export const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
export const PHONE = /(?<![\w+])(?:\+|\b0|\b61)\d[\d\s().-]{6,18}\d(?!\d)/g;
/** Em dash and horizontal bar (banned in all copy), and a spaced en dash used as one. */
export const DASH = /\s*[—―]\s*|\s+–\s+/g;
export const DIRECTIVE = /\[\[\s*([a-zA-Z]+)\s*:?([^\]]*)\]\]/g;
export const OPEN_DIRECTIVE = /\[\[\s*([a-zA-Z]+)\s*:?([^\]]*)$/;
