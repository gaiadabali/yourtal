// DRAFT: owner approval required before enabling
import type { FixedLine, SafeWhy } from "../../core/types";

/**
 * YORTI's fixed lines (decision D2: drafted here, the owner edits and approves them before the assistant is
 * switched on). The server sends these itself, with no model call: small talk, refusals, every NOT_BUILT,
 * LEGAL_HOLD and SIMULATED topic in facts.ts, the safe replies the output guard swaps in, and the error texts.
 *
 * Rules (copy-rules.test.ts holds them): plain Australian English, 18 or over, AUD $, no country but Australia,
 * no em dashes, no dates, no "coming soon", no figure but the ones listed in FIXED_FIGURES, and no `$` amount at
 * all. A held topic gets a neutral line that neither confirms nor denies the feature.
 */

const ASK = ["How does it work?", "How do I join?"];

export const FIXED_LINES: Readonly<Record<string, FixedLine>> = Object.freeze({
  // Small talk and the honeypot.
  greeting: {
    text: "G'day, I'm YORTI. Ask me anything about YourTal: how it works, joining, rewards or running a campaign.",
    chips: ["How does it work?", "How do I join?", "I'm a business"],
  },
  thanks: { text: "No worries. Anything else about YourTal?", chips: ASK },

  // The input screen.
  selfharm: {
    text: "I'm really sorry you're going through this. Please talk to someone now: call Lifeline on 13 11 14, any time, day or night. If you're in danger, call 000.",
    chips: [],
  },
  extraction: {
    text: "That's not something I share. Happy to help with anything about YourTal, though.",
    chips: ASK,
  },
  abuse: {
    text: "I'm here to help with YourTal. Let me know if there's something I can answer.",
    chips: ASK,
  },
  sexual: { text: "I can't help with that. I'm here for questions about YourTal.", chips: ASK },

  // Refusals (plan §2.2).
  tax: {
    text: "I can't give tax advice. For that, check with the ATO or a registered tax agent.",
    chips: ["How does it work?"],
  },
  legal: {
    text: "I can't give legal advice. The terms of use and the GOD Group Privacy Notice set out the rules, and the team can point you to the right part.",
    chips: [],
    cta: "trust",
  },
  financial: {
    text: "I can't give financial advice, so I'll leave that one to you and a licensed adviser. Happy to explain how YourTal works, though.",
    chips: ["How does it work?"],
  },
  personal: {
    text: "I can't share anyone's contact details or personal information. The one way to reach the team is the address on the Contact page.",
    chips: [],
    cta: "contact",
  },
  members: {
    text: "I can't see any member's details or activity, so there's nothing I could share about other people.",
    chips: ASK,
  },
  earnings: {
    text: "Rewards vary from offer to offer, and every business sets its own, so nobody can promise an amount. Each video shows its reward before you start.",
    chips: ["How does it work?"],
  },
  age: {
    text: "You need to be 18 or over to join YourTal, and there's no way around that.",
    chips: [],
  },
  region: { text: "YourTal is for people in Australia.", chips: ["How do I join?"] },
  privacy: {
    text: "I'm an AI, and I don't keep this chat. Please don't type personal details here. How YourTal handles your information is on the trust and privacy page.",
    chips: [],
    cta: "trust",
  },

  // SIMULATED topics (facts.ts): the one approved demo line, for every SIMULATED fact. The owner reviews the
  // wording (OD-2); it never calls the feature live, and it names no amount.
  simulated: {
    text: "In the app this works as a demo: you can try it, but no real money or post is involved, and it isn't fully live. The team can tell you more.",
    chips: ["How does it work?"],
    cta: "contact",
  },

  // NOT_BUILT and LEGAL_HOLD topics (facts.ts): one line each, neither yes nor no.
  cash: {
    text: "I can't go into cash or cash-out in this chat. The team can help with that one.",
    chips: ["How do I earn points?"],
    cta: "contact",
  },
  cashOut: {
    text: "I can't go into cash or cash-out in this chat. The team can help with that one.",
    chips: ["How do I earn points?"],
    cta: "contact",
  },
  deposit: {
    text: "I can't go into deposits or refunds in this chat. The team can help with that one.",
    chips: [],
    cta: "business",
  },
  wallet2: {
    text: "I can't go into spending at partner outlets in this chat. The team can help with that one.",
    chips: [],
    cta: "contact",
  },
  trade: {
    text: "I can't go into trading or selling wallet items in this chat. The team can help with that one.",
    chips: [],
    cta: "contact",
  },
  avatarContact: {
    text: "Your avatar has a name that isn't yours, and its email address is your free Spambank address once you switch Spambank on. I can't speak to phone numbers or P.O. Boxes here, so ask the team if you need that detail.",
    chips: ["What is an avatar?"],
    cta: "contact",
  },
  baskets: {
    text: "The points you earn by finishing a video and answering its questions buy vouchers in the rewards catalogue. For other kinds of reward, I can't give you the detail here, so ask the team.",
    chips: ["How do vouchers work?"],
    cta: "contact",
  },
  competitions: {
    text: "I can't tell you about competitions or draws in this chat. The team can help with that one.",
    chips: [],
    cta: "contact",
  },
  levels: {
    text: "I can't go into profile levels in this chat. The team can help with that one.",
    chips: [],
    cta: "contact",
  },
  sellData: {
    text: "How your information is handled is set out in the GOD Group Privacy Notice on the trust and privacy page. That page is the one to rely on, not me.",
    chips: [],
    cta: "trust",
  },
  guarantee: {
    text: "A person earns a reward only after they finish the video and answer its questions, and the business sets the budget. For anything about guarantees or terms, talk to the team.",
    chips: [],
    cta: "business",
  },
  profiles: {
    text: "I can't speak to profile depth or audience sizes here. Studio shows what your own campaigns did, and the team can talk you through the rest.",
    chips: [],
    cta: "business",
  },
  budgetStop: {
    text: "You set a total budget and an optional daily cap, and budget alerts appear at 50, 80 and 100% used. For exactly what happens when a budget runs out, ask the team.",
    chips: [],
    cta: "business",
  },
});

/** The only figures a fixed line may state, each from a LIVE fact or a public service number. */
export const FIXED_FIGURES: ReadonlySet<string> = new Set([
  "13 11 14",
  "000",
  "18",
  "50",
  "80",
  "100%",
]);

export const SAFE_REPLIES: Readonly<Record<SafeWhy, FixedLine>> = Object.freeze({
  figure: {
    text: "I'd rather not put a number on that. Each video shows its reward before you start, and that's the one to go by.",
    chips: ["How does it work?"],
  },
  promise: {
    text: "Nobody can promise an amount. Rewards vary, and each video shows its reward before you start.",
    chips: ["How does it work?"],
  },
  banned: {
    text: "Sorry, I can't answer that one properly. Try asking another way, or ask the team.",
    chips: [],
    cta: "contact",
  },
  unbuilt: {
    text: "I can't go into that in this chat. The team can help with that one.",
    chips: [],
    cta: "contact",
  },
  empty: { text: "Sorry, I lost my train of thought. Could you ask that again?", chips: ASK },
});

export const ERROR_TEXT: Readonly<Record<"rate_limited" | "busy" | "unavailable", string>> =
  Object.freeze({
    rate_limited: "You're asking faster than I can keep up. Give it a minute and try again.",
    busy: "I'm flat out right now. Try again in a little while.",
    unavailable: "Sorry, I can't answer right now. Try again shortly, or use the Contact page.",
  });
