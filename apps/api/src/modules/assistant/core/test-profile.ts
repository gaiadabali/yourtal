import type { BrandProfile, FixedLine, SafeWhy } from "./types";

/**
 * A small brand for the engine's own tests: the engine must work with any profile, and its tests should not
 * change when YORTI's wording does. Not imported outside tests.
 */
const PAGES: Readonly<Record<string, string>> = {
  "/": "Home",
  "/help/": "Help",
  "/contact/": "Contact",
};

const SAFE: Record<SafeWhy, FixedLine> = {
  figure: { text: "SAFE figure", chips: ["How does it work?"] },
  promise: { text: "SAFE promise", chips: [] },
  banned: { text: "SAFE banned", chips: [] },
  unbuilt: { text: "SAFE unbuilt", chips: [], cta: "contact" },
  empty: { text: "SAFE empty", chips: [] },
};

export const TEST_CONTACT = "hello@example.test";

export const testProfile: BrandProfile = {
  id: "test",
  name: "TESTY",
  referer: "https://site.example.test",
  appTitle: "Test",
  contactEmail: TEST_CONTACT,
  pages: PAGES,
  allowedHref(href) {
    if (href.toLowerCase() === `mailto:${TEST_CONTACT}`) return href;
    if (href === "https://member.example.test/register") return href;
    let path = href;
    if (/^https?:\/\/site\.example\.test(?:\/|$)/i.test(href)) {
      path = new URL(href).pathname;
    } else if (!href.startsWith("/") || href.startsWith("//")) {
      return null;
    }
    const withSlash = path.endsWith("/") ? path : `${path}/`;
    if (PAGES[path] !== undefined) return path;
    return PAGES[withSlash] !== undefined ? withSlash : null;
  },
  facts: [
    {
      id: "what",
      text: "Testy rewards you for finishing a video and answering its questions.",
      status: "LIVE",
      source: "test",
      approvedOn: null,
      page: "/",
      keywords: "reward earn",
    },
    {
      id: "bonus",
      text: "The accuracy bonus is up to 40% extra when every answer is right.",
      status: "LIVE",
      source: "test",
      approvedOn: null,
      page: "/help/",
    },
    {
      id: "secret-plan",
      text: "UNBUILT-TEXT cash leaves the wallet whenever you like.",
      status: "NOT_BUILT",
      source: "test",
      approvedOn: null,
      page: "/",
      keywords: "cash wallet reward earn video",
    },
  ],
  synonyms: [{ t: ["money", "paid"], x: ["reward", "earn"] }],
  preRoute(text) {
    if (/\bcash\b/i.test(text)) return { key: "cash", route: "canned" };
    if (/\btax\b/i.test(text)) return { key: "tax", route: "refused" };
    return null;
  },
  fixedLine(key) {
    const lines: Record<string, FixedLine> = {
      greeting: { text: "Hi, I'm TESTY. Ask me anything about Testy.", chips: ["How do I join?"] },
      thanks: { text: "No worries.", chips: [] },
      selfharm: { text: "Please call Lifeline on 13 11 14, or 000 in danger.", chips: [] },
      cash: { text: "FIXED cash line.", chips: [] },
      tax: { text: "FIXED no tax advice.", chips: [] },
    };
    return lines[key] ?? { text: `FIXED ${key}.`, chips: [] };
  },
  safeReply: (why) => SAFE[why],
  errorText: (code) => `ERROR ${code}`,
  banned: [/indonesia|rupiah|\bIDR\b/i, /A\$/, /\bcoming soon\b/i, /\bunder[- ]?18/i],
  unbuilt: [/\bcash[- ]?out\b/i, /\bP\.?\s?O\.?\s?Box/i],
  heldPhrases: ["coming soon", "under 18", "cash out", "you will earn", "per cent"],
  classify: (text) => (/^(hi|hello|g'?day)\b/i.test(text.trim()) ? "greeting" : "question"),
  defaultCta: (intent) => (intent === "join" ? "join" : undefined),
  systemPrompt: ({ facts, pagePath }) =>
    `You are TESTY.\n# FACTS\n${facts.map((f) => `- ${f.text}`).join("\n")}\n# PAGE ${pagePath}`,
};
