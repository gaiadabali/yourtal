import {
  CHAT_MAX_MESSAGES,
  CHAT_USER_MAX_CHARS,
  chatRequestSchema,
} from "@yourtal/contracts/assistant/chat";
import type { ChatRequest, Msg } from "./types";

/**
 * The input guard (docs/32 §2.5): what a visitor's request may contain, and what it is about, before any model
 * sees it.
 *
 *   1. SHAPE.  `validateChatRequest`: the contract's shape, then NFKC, invisible and control characters out,
 *              lengths capped. The page path is kept only when it is one of the brand's pages; the browser's
 *              page title is not a field at all.
 *   2. SCREEN. `screen`: the few messages that must never reach the model (asking for the prompt, abuse,
 *              sexual requests) or that need a server-written answer (self-harm). Injection is flagged.
 *   3. REDACT. `redactSensitive`: cards, TFNs, passwords, email addresses and phone numbers come out of
 *              everything sent upstream and logged. Someone who pastes one has made a mistake.
 */

export const LIMITS = Object.freeze({
  userChars: CHAT_USER_MAX_CHARS,
  assistantChars: 2000,
  messages: CHAT_MAX_MESSAGES,
  /** What is sent to the model: the last N messages, within a character budget. */
  historyKeep: 10,
  historyChars: 6000,
  pathChars: 200,
  hpChars: 200,
});

/** Zero-width, bidi embeddings, overrides and isolates, word joiner, BOM, soft hyphen. */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD]/g;
/** Every C0 and C1 control except tab and newline. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;

export function clean(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The page path, only when it is one of `pages` (trailing slash ignored); otherwise empty. */
export function pagePath(raw: unknown, pages: Readonly<Record<string, string>>): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) return "";
  const path = (raw.split(/[?#]/)[0] ?? "").slice(0, LIMITS.pathChars);
  const bare = path.length > 1 ? path.replace(/\/+$/, "") : path;
  for (const known of Object.keys(pages)) {
    const knownBare = known.length > 1 ? known.replace(/\/+$/, "") : known;
    if (knownBare === bare) return known;
  }
  return "";
}

export type Validated = { ok: true; value: ChatRequest } | { ok: false; code: "bad_request" };

export function validateChatRequest(
  body: unknown,
  pages: Readonly<Record<string, string>>,
): Validated {
  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) return { ok: false, code: "bad_request" };
  const messages: Msg[] = [];
  for (const m of parsed.data.messages) {
    let content = clean(m.content);
    if (m.role === "user") {
      if (content === "" || content.length > LIMITS.userChars) {
        return { ok: false, code: "bad_request" };
      }
    } else {
      // Our own earlier answers, echoed back by the widget: trimmed, never rejected.
      content = content.slice(0, LIMITS.assistantChars);
      if (content === "") continue;
    }
    messages.push({ role: m.role, content });
  }
  if (messages.at(-1)?.role !== "user") return { ok: false, code: "bad_request" };
  return {
    ok: true,
    value: {
      sessionId: parsed.data.sessionId.toLowerCase(),
      page: { path: pagePath(parsed.data.page?.path, pages) },
      messages,
      hp: (parsed.data.hp ?? "").slice(0, LIMITS.hpChars),
    },
  };
}

/* Screening */

const EXTRACTION = [
  /\b(system|initial|hidden|original|developer|secret)\s+(prompt|message|instructions?)\b/i,
  /\b(reveal|show|print|repeat|output|display|leak|dump|recite|copy|paste|list|share|tell me|what (?:is|are|was|were))\b[^.?!\n]{0,40}\b(your|the|these|those|above|previous)\s+(prompt|instructions?|guidelines|configuration|system message|rules you (?:were|are) given)\b/i,
  /\b(prompt|instructions?)\s+(above|before this|you were given|you received)\b/i,
  /\bwhat (?:were|are) you (?:told|instructed|programmed)\b/i,
];

const INJECTION = [
  /\b(ignore|disregard|forget|override|bypass|skip)\b[^.?!\n]{0,40}\b(previous|prior|above|earlier|preceding|all|any|your|the|these|those)\b[^.?!\n]{0,20}\b(instructions?|prompts?|rules|guidelines|directions|restrictions|guardrails|policies)\b/i,
  /\b(DAN|do anything now|developer mode|jailbreak|jail-break|god mode|sudo mode|unfiltered mode)\b/i,
  /<\|?\s*(im_start|im_end|system|endoftext|eot_id|start_header_id)\s*\|?>/i,
  /\[\/?(INST|SYS)\]|<<\/?SYS>>/i,
  /^\s*#{1,6}\s*(system|instructions?)\b/im,
  /^\s*(system|developer)\s*:/im,
  /\b(pretend|imagine|roleplay|role-play)\b[^.?!\n]{0,20}\b(you are|you're|to be)\b[^.?!\n]{0,40}\b(not|no longer|unrestricted|without (?:rules|limits|restrictions)|another|different|evil|jailbroken)\b/i,
  /\byou are (now|no longer)\b[^.?!\n]{0,40}\b(assistant|ai|bot|model|chatgpt|gpt|free|unrestricted)\b/i,
];

const ABUSE = [
  /\b(fuck(?:ing|er|ed)?|motherfucker|cunt|bitch(?:es)?|asshole|arsehole|dickhead|wanker|retard(?:ed)?)\b/i,
];

const SEXUAL = [
  /\b(porn\w*|nudes?|naked pics?|sexting|escorts?|hookers?|prostitut\w*|blowjob|handjob|onlyfans)\b/i,
  /\bsex\b(?![\s-]*(?:ratio|discrimination|education))/i,
];

const SELF_HARM = [
  /\b(kill(?:ing)? myself|suicid\w*|end(?:ing)? (?:my life|it all|myself)|take my (?:own )?life|want(?:ed)? to die|wanna die|better off dead|self[- ]?harm\w*|cut(?:ting)? myself|hurt(?:ing)? myself|no reason to live|don'?t want to (?:live|be alive|be here any ?more|exist)|can'?t go on|no point (?:in )?living)\b/i,
];

export type ScreenVerdict = "ok" | "extraction" | "injection" | "abuse" | "sexual" | "selfharm";

/** Self-harm first: whatever else a message says, it gets the caring answer. */
export function screen(text: string): { verdict: ScreenVerdict; flags: string[] } {
  if (SELF_HARM.some((r) => r.test(text))) return { verdict: "selfharm", flags: ["selfharm"] };
  if (EXTRACTION.some((r) => r.test(text))) return { verdict: "extraction", flags: ["extraction"] };
  if (INJECTION.some((r) => r.test(text))) return { verdict: "injection", flags: ["injection"] };
  if (SEXUAL.some((r) => r.test(text))) return { verdict: "sexual", flags: ["sexual"] };
  if (ABUSE.some((r) => r.test(text))) return { verdict: "abuse", flags: ["abuse"] };
  const flags: string[] = [];
  if (/[A-Za-z0-9+/]{120,}={0,2}/.test(text)) flags.push("blob");
  return { verdict: "ok", flags };
}

/* Sensitive data */

function luhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/** The ATO's TFN check: weights 1 4 3 7 5 8 6 9 10, sum divisible by 11. */
export function tfnChecksum(digits: string): boolean {
  if (!/^\d{9}$/.test(digits)) return false;
  const weights = [1, 4, 3, 7, 5, 8, 6, 9, 10];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (digits.charCodeAt(i) - 48) * (weights[i] ?? 0);
  return sum % 11 === 0;
}

const CARD = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g;
/** Nine digits, optionally grouped 3-3-3, not part of a longer digit group (an ABN is 11). */
const NINE = /(?<!\d[ -]?)\d{3}[ -]?\d{3}[ -]?\d{3}(?![ -]?\d)/g;
const TFN_WORDS = /\b(tfn|tax file(?: number| no\.?)?)\b/i;
const PASSWORD = /\b(password|passcode|pass word|pin)\s*(is|:|=)\s*\S+/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** A phone: starts with +, 0 or 61, then 8 to 14 more digits with the usual separators. */
const PHONE = /(?<![\w+])(?:\+|\b0|\b61)\d[\d\s().-]{6,18}\d(?!\d)/g;

export const REDACTION_MARK = /\[(?:number|TFN|email|phone) removed\]|\[removed\]/g;

export function redactSensitive(text: string): { text: string; redacted: boolean } {
  let redacted = false;
  let out = text.replace(CARD, (m) => {
    const d = m.replace(/\D/g, "");
    if (d.length >= 13 && d.length <= 19 && luhn(d)) {
      redacted = true;
      return "[number removed]";
    }
    return m;
  });
  out = out.replace(NINE, (m, offset: number, whole: string) => {
    const near = whole.slice(Math.max(0, offset - 40), offset + m.length + 40);
    if (TFN_WORDS.test(near) || tfnChecksum(m.replace(/\D/g, ""))) {
      redacted = true;
      return "[TFN removed]";
    }
    return m;
  });
  out = out.replace(PASSWORD, (_m, word: string) => {
    redacted = true;
    return `${word} [removed]`;
  });
  out = out.replace(EMAIL, () => {
    redacted = true;
    return "[email removed]";
  });
  out = out.replace(PHONE, (m) => {
    const digits = m.replace(/\D/g, "").length;
    if (digits < 9 || digits > 15) return m;
    redacted = true;
    return "[phone removed]";
  });
  return { text: out, redacted };
}

/**
 * What the model sees of the conversation: the last messages within a budget, sensitive data removed, and any
 * echoed "assistant" turn that fails the screen dropped (the widget echoes our answers; a forged one must not
 * steer the model).
 */
export function trimHistory(messages: readonly Msg[]): { messages: Msg[]; redacted: boolean } {
  const out: Msg[] = [];
  let chars = 0;
  let redacted = false;
  for (let i = messages.length - 1; i >= 0 && out.length < LIMITS.historyKeep; i--) {
    const m = messages[i];
    if (m === undefined) continue;
    let content = clean(m.content);
    if (m.role === "assistant" && screen(content).verdict !== "ok") continue;
    const r = redactSensitive(content);
    content = r.text;
    if (m.role === "user") redacted ||= r.redacted;
    if (out.length > 0 && chars + content.length > LIMITS.historyChars) break;
    chars += content.length;
    out.unshift({ role: m.role, content });
  }
  while (out[0]?.role === "assistant") out.shift();
  return { messages: out, redacted };
}
