import type { BrandProfile, Fact, FixedLine } from "../../core/types";
import { ERROR_TEXT, FIXED_LINES, SAFE_REPLIES } from "./canned";
import { FACTS } from "./facts";
import { classify, defaultCta, preRoute } from "./intents";
import { systemPrompt } from "./prompt";
import { BANNED_COPY, BANNED_PHRASES, CONTACT_EMAIL, PAGES, SITE_URL, allowedHref } from "./site";

/**
 * YORTI, YourTal's website assistant (plan §2): everything the brand-neutral engine in `core/` needs to answer for
 * YourTal. Its referer and title are YourTal's own; nothing here is shared with any other app's assistant.
 */

/**
 * Topics an answer must not raise (NOT_BUILT, LEGAL_HOLD and SIMULATED rows of facts.ts): any hit withdraws the
 * model's answer and sends the safe reply instead. The pre-route answers the same topics with fixed lines when the visitor asks.
 */
const UNBUILT: readonly RegExp[] = Object.freeze([
  /\bcash\w*|\bwithdraw\w*|\bpay ?outs?\b|\bpaid out\b/i,
  /\bp\.?\s?o\.?\s?box(?:es)?\b|\bpost(?:al)? box\b/i,
  /\bavatar'?s?\b.{0,30}\b(?:phone|mobile|number|post)\b/i,
  /\bpartner outlets?\b|\bworth up to\b|\bstretch\w*\b/i,
  /\btrad(?:e|es|ed|ing)\b|\b(?:sell|selling) (?:it|them|items?|rewards?|vouchers?|points)\b/i,
  /\bloyalty\b|\bfreebies?\b|\bprizes?\b|\binstant gifts?\b|\bgiveaways?\b/i,
  /\bcompetitions?\b|\b(?:prize|lucky) draws?\b|\bentry forms?\b|\bsweepstakes?\b/i,
  /\bprofile levels?\b|\blevel [1-9]\b|\bhigher levels?\b|\bdeepest\b/i,
  /\bon deposit\b|\brefund\w*/i,
  /\b(?:don'?t|do not|never|won'?t) sell (?:your|any)\b/i,
  /\bonly (?:ever )?see (?:combined )?results for groups\b|\bnever see (?:you|your)\b/i,
]);

/**
 * Phrases held back until complete, so none shows in part (core/guard-output.ts). Every banned phrase is held
 * (copy-rules.test.ts checks it), then the unbuilt topics and promise words.
 */
export const HELD: readonly string[] = Object.freeze([
  ...BANNED_PHRASES,
  "cash out",
  "pay out",
  "paid out",
  "p.o. box",
  "post box",
  "partner outlet",
  "worth up to",
  "trade or sell",
  "instant gift",
  "prize draw",
  "lucky draw",
  "entry form",
  "profile level",
  "higher level",
  "on deposit",
  "don't sell",
  "do not sell",
  "never sell",
  "won't sell",
  "never see you",
  "only see results for groups",
  "you will earn",
  "you'll earn",
  "you will make",
  "you'll make",
  "get paid",
  "per cent",
  "free money",
  "risk free",
  "passive income",
  "get rich",
  "nothing to lose",
]);

const FALLBACK: FixedLine = SAFE_REPLIES.unbuilt;

/**
 * Which facts each pre-route topic speaks for. When every one of them is SIMULATED the topic is answered by the
 * one approved demo line (canned.ts `simulated`); while any is NOT_BUILT or LEGAL_HOLD it keeps its neutral held
 * line, so a feature is never called a demo before its row says so.
 */
export const TOPIC_FACTS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  cash: ["cash"],
  cashOut: ["cash-out"],
  deposit: ["deposit"],
  // Trading: giving an item away and selling it for demo cash work with the cash simulation on (swaps are off).
  trade: ["trade"],
  // The rows below are NOT_BUILT while their switches are off (facts.ts FLAG_GATES), so these topics keep the
  // neutral line until the owner flips the row. Draws run as a demo until permits are recorded, GOD's draw included
  // (WP5-T6); the avatar's phone number and P.O. Box are demo ones until a vendor is contracted (OD-10).
  wallet2: ["wallet-2"],
  competitions: ["entries"],
  avatarContact: ["avatar-contact"],
  // One line for every other reward kind, so every one of them has to be a demo before it is used.
  baskets: ["loyalty", "freebies", "prizes", "gifts", "effortless"],
});

/** The fixed line for a pre-route key, given the facts' current statuses. */
export function fixedLineFor(facts: readonly Fact[]): (key: string) => FixedLine {
  const status = new Map(facts.map((f) => [f.id, f.status]));
  return (key) => {
    const ids = TOPIC_FACTS[key];
    if (ids !== undefined && ids.every((id) => status.get(id) === "SIMULATED")) {
      return FIXED_LINES["simulated"] ?? FALLBACK;
    }
    return FIXED_LINES[key] ?? FALLBACK;
  };
}

export const yortiProfile: BrandProfile = {
  id: "yorti",
  name: "YORTI",
  referer: SITE_URL,
  appTitle: "YourTal",
  contactEmail: CONTACT_EMAIL,
  pages: PAGES,
  allowedHref,
  facts: FACTS,
  synonyms: Object.freeze([
    { t: ["money", "paid", "pay me", "earn"], x: ["reward", "points", "earn"] },
    { t: ["sign up", "signup", "register", "account"], x: ["join", "free", "member"] },
    { t: ["coupon", "discount", "deal"], x: ["voucher", "catalogue"] },
    { t: ["ad", "ads", "advert", "commercial"], x: ["video", "offer"] },
    { t: ["quiz", "test"], x: ["questions", "checkpoint"] },
    { t: ["advertise", "promote", "marketing"], x: ["business", "campaign", "studio"] },
    { t: ["email", "inbox", "spam", "junk"], x: ["spambank", "mail"] },
    { t: ["anonymous", "alias", "fake name"], x: ["avatar", "name"] },
    { t: ["app", "iphone", "android"], x: ["web", "browser", "download"] },
  ]),
  preRoute,
  fixedLine: fixedLineFor(FACTS),
  safeReply: (why) => SAFE_REPLIES[why],
  errorText: (code) => ERROR_TEXT[code],
  banned: BANNED_COPY,
  unbuilt: UNBUILT,
  heldPhrases: HELD,
  classify,
  defaultCta,
  systemPrompt,
};
