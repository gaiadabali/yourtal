import type { AssistantCta } from "@yourtal/contracts/assistant/chat";
import {
  BARE_DOMAIN,
  BARE_URL,
  DASH,
  DIRECTIVE,
  EMAIL,
  FENCE,
  FOREIGN_NAMES,
  HEADING,
  IMAGE,
  LINK,
  OPEN_DIRECTIVE,
  PHONE,
  SCALE_WORDS,
  TAG,
  findFigures,
  findPromise,
} from "./output-rules";
import type { Actions, BrandProfile, FixedLine, SafeWhy, Source } from "./types";

/**
 * The output guard: a streaming filter between the model and the visitor (docs/32 §2.5, A4).
 *
 * The model's text arrives in arbitrary pieces. The filter holds back the tail that could still turn into
 * something unsafe (the word being written, a number and the word after it, the first words of a banned
 * phrase, a half-written link or directive, trailing whitespace), cleans what is complete, judges the WHOLE
 * text so far, and only then lets it out. So a banned phrase split over any number of deltas is judged once
 * it is complete, before any of it is shown.
 *
 * When the complete text breaks a rule (a figure not in the facts, a promise, banned copy, an unbuilt topic,
 * another app's name), the model is stopped and the whole answer is replaced by the brand's fixed safe reply.
 * Links off the allow-list lose their target, other emails and phones become the contact address, em dashes
 * become commas, and the answer stops at MAX_CHARS.
 */

export const MAX_CHARS = 3200;
/** Longest tail held for a link before it is released anyway (it was not a link after all). */
const MAX_HOLD = 400;

export type GuardProfile = Pick<
  BrandProfile,
  "allowedHref" | "contactEmail" | "banned" | "unbuilt" | "heldPhrases" | "pages"
> & { safeReply(why: SafeWhy): FixedLine };

export interface FilterOptions {
  readonly profile: GuardProfile;
  /** Figure keys (`findFigures`) the facts state; any other figure withdraws the answer. */
  readonly allowedFigures: ReadonlySet<string>;
  readonly defaultCta?: AssistantCta;
  readonly pagePath: string;
  readonly looking?: Source;
}

export interface FilterEnd {
  readonly tail: string;
  readonly replace?: string;
  readonly why?: SafeWhy;
  readonly actions: Actions;
  readonly sources: Source[];
  readonly flags: string[];
}

export interface OutputFilter {
  push(delta: string): { text: string; stop?: boolean };
  end(): FilterEnd;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** For each phrase, a pattern matching a strict word-prefix of it at the end of the text. */
export function phrasePrefixes(phrases: readonly string[]): RegExp[] {
  const out: RegExp[] = [];
  for (const phrase of phrases) {
    const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (let k = words.length - 1; k >= 1; k--) {
      const body = words.slice(0, k).map(escapeRe).join("\\s+");
      // The trailing whitespace is a lookahead, so the match ends where the phrase's words end: the cut
      // is then the start of the first held word, never the middle of it ("co|ming").
      out.push(new RegExp(`(?:^|[^\\p{L}\\p{N}])(${body})(?=\\s*$)`, "iu"));
    }
  }
  return out;
}

/** Where the safe part of `s` ends: everything after it may still change meaning. */
export function safeCut(s: string, prefixes: readonly RegExp[]): number {
  let cut = s.length;
  const ws = Math.max(s.lastIndexOf(" "), s.lastIndexOf("\n"), s.lastIndexOf("\t"));
  if (ws < s.length - 1) cut = ws + 1;
  for (let guard = 0; guard < 16; guard++) {
    const p = s.slice(0, cut);
    let c = cut;
    // Trailing whitespace leaves with the next word, so a dash or a closing directive can still join it.
    const space = /\s+$/.exec(p);
    if (space) c = Math.min(c, space.index);
    // An amount arriving digit by digit.
    const run = /[0-9+$()\s.,–—/-]*$/.exec(p);
    if (run && /\d|\+$|\$$/.test(run[0])) {
      const lead = /^\s*/.exec(run[0])?.[0].length ?? 0;
      c = Math.min(c, run.index + lead);
    }
    // A number and the one word after it: "40 per" may become "40 per cent".
    const numWord = /(?:\$\s?)?\d[\d.,]*%?[ \t]+[^\s\d]+$/.exec(p);
    if (numWord) c = Math.min(c, numWord.index);
    // The first words of a phrase that is only banned whole.
    for (const re of prefixes) {
      const m = re.exec(p);
      if (m?.[1] !== undefined) c = Math.min(c, m.index + m[0].length - m[1].length);
    }
    // Structures that leave in one piece: "[[cta: join]]" and "[Help](/help/)".
    const d = p.lastIndexOf("[[");
    if (d >= 0 && !p.includes("]]", d)) c = Math.min(c, d);
    if (p.endsWith("[")) c = Math.min(c, p.length - 1);
    const l = p.lastIndexOf("[");
    if (l >= 0 && l < c && p[l - 1] !== "[") {
      const tail = p.slice(l);
      const complete = /^\[[^\]\n]*\]\([^)\n]*\)/.test(tail);
      const broken =
        /^\[[^\]\n]*\n/.test(tail) ||
        /^\[[^\]\n]*\][^(]/.test(tail) ||
        /^\[[^\]\n]*\]\([^)\n]*\n/.test(tail);
      if (!complete && !broken && s.length - l <= MAX_HOLD) c = Math.min(c, l);
    }
    const lineStart = p.lastIndexOf("\n") + 1;
    if (lineStart < p.length && /^#{1,6}(?:[ \t]|$)/.test(p.slice(lineStart))) {
      c = Math.min(c, lineStart);
    }
    if (c === cut) break;
    cut = c;
  }
  return Math.max(0, cut);
}

const CTA_WORDS: Readonly<Record<string, AssistantCta>> = {
  join: "join",
  signup: "join",
  register: "join",
  start: "join",
  business: "business",
  studio: "business",
  contact: "contact",
  human: "contact",
  support: "contact",
  email: "contact",
  trust: "trust",
  privacy: "trust",
};

interface Acc {
  next: string[];
  cta?: AssistantCta;
  flags: Set<string>;
}

function readDirective(name: string, body: string, acc: Acc): void {
  const n = name.toLowerCase();
  if (n === "next" || n === "suggest") {
    for (const raw of body.split("|")) {
      const chip = raw
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[*_`#[\]<>]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (chip.length < 2 || chip.length > 60) continue;
      // A chip is a question the visitor may send: no links, addresses or figures the guard never judged.
      if (/https?:|www\.|@|\d/.test(chip)) continue;
      const cased = chip.charAt(0).toUpperCase() + chip.slice(1);
      if (!acc.next.some((c) => c.toLowerCase() === cased.toLowerCase())) acc.next.push(cased);
    }
  } else if (n === "cta") {
    const cta = CTA_WORDS[body.trim().toLowerCase()];
    if (cta !== undefined) acc.cta = cta;
  }
}

export function sanitize(seg: string, profile: GuardProfile, acc: Acc): string {
  const mark = (flag: string): string => {
    acc.flags.add(flag);
    return "";
  };
  let t = seg.replace(DIRECTIVE, (_m, name: string, body: string) => {
    readDirective(name, body, acc);
    return "";
  });
  t = t.replace(FENCE, () => mark("markup"));
  t = t.replace(IMAGE, () => mark("markup"));
  t = t.replace(TAG, () => mark("markup"));
  t = t.replace(HEADING, (_m, h: string) => `**${h.replace(/\*\*/g, "").trim()}**`);
  const kept: string[] = [];
  const keep = (s: string): string => {
    kept.push(s);
    return `\u0000${String(kept.length - 1)}\u0000`;
  };
  t = t.replace(LINK, (_m, text: string, href: string) => {
    const ok = profile.allowedHref(href.trim().replace(/^<|>$/g, ""));
    const label = text.replace(/[[\]]/g, "");
    if (ok === null) return label + mark("link-dropped");
    return keep(`[${label}](${ok})`);
  });
  t = t.replace(BARE_URL, (u) => {
    const ok = profile.allowedHref(/^www\./i.test(u) ? `https://${u}` : u);
    return ok === null ? mark("url-dropped") : keep(ok);
  });
  t = t.replace(EMAIL, (e) => {
    if (e.toLowerCase() === profile.contactEmail.toLowerCase()) return keep(e);
    acc.flags.add("email-replaced");
    return keep(profile.contactEmail);
  });
  t = t.replace(BARE_DOMAIN, (d) =>
    profile.allowedHref(`https://${d}`) === null ? mark("url-dropped") : d,
  );
  t = t.replace(PHONE, (p) => {
    const digits = p.replace(/\D/g, "").length;
    if (digits < 9 || digits > 15) return p;
    acc.flags.add("phone-replaced");
    return keep(profile.contactEmail);
  });
  t = t.replace(DASH, () => {
    acc.flags.add("dash");
    return ", ";
  });
  // eslint-disable-next-line no-control-regex
  return t.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => kept[Number(i)] ?? "");
}

export function createOutputFilter(opts: FilterOptions): OutputFilter {
  const { profile, allowedFigures } = opts;
  const prefixes = phrasePrefixes(profile.heldPhrases);
  let buf = "";
  let emitted = "";
  /** Whitespace already cleaned but not sent: it leaves only when text follows it. */
  let pending = "";
  const state: { why: SafeWhy | null; runaway: boolean } = { why: null, runaway: false };
  const acc: Acc = { next: [], flags: new Set() };

  /** Judges the whole text so far; records the first violation. */
  const judge = (text: string): SafeWhy | null => {
    let found: SafeWhy | null = null;
    if (FOREIGN_NAMES.some((re) => re.test(text)) || profile.banned.some((re) => re.test(text))) {
      found = "banned";
    } else if (SCALE_WORDS.test(text)) {
      found = "figure";
    } else if (profile.unbuilt.some((re) => re.test(text))) {
      found = "unbuilt";
    } else if (findFigures(text).some((key) => !allowedFigures.has(key))) {
      found = "figure";
    } else if (findPromise(text) !== null) {
      found = "promise";
    }
    if (found !== null) {
      state.why = found;
      acc.flags.add(`withdrawn:${found}`);
    }
    return found;
  };

  return {
    push(delta) {
      if (state.why !== null || state.runaway) return { text: "", stop: true };
      buf += delta;
      const cut = safeCut(buf, prefixes);
      if (cut === 0) return { text: "" };
      let seg = pending + sanitize(buf.slice(0, cut), profile, acc);
      buf = buf.slice(cut);
      const trailing = /\s+$/.exec(seg);
      pending = trailing ? trailing[0] : "";
      if (trailing) seg = seg.slice(0, trailing.index);
      if (seg === "") return { text: "" };
      if (judge(emitted + seg) !== null) return { text: "", stop: true };
      if (emitted.length + seg.length > MAX_CHARS) {
        state.runaway = true;
        acc.flags.add("runaway");
        const room = seg.slice(0, Math.max(0, MAX_CHARS - emitted.length));
        const lastSpace = room.lastIndexOf(" ");
        const out = lastSpace > 0 ? room.slice(0, lastSpace) : room;
        emitted += out;
        return { text: out, stop: true };
      }
      emitted += seg;
      return { text: seg };
    },

    end() {
      let tail = "";
      if (state.why === null && !state.runaway && buf !== "") {
        let rest = buf;
        const open = OPEN_DIRECTIVE.exec(rest);
        if (open) {
          readDirective(open[1] ?? "", open[2] ?? "", acc);
          rest = rest.slice(0, open.index);
        }
        tail = pending + sanitize(rest, profile, acc);
        tail =
          judge(emitted + tail) === null
            ? tail.slice(0, Math.max(0, MAX_CHARS - emitted.length))
            : "";
      }
      buf = "";
      pending = "";
      const whole = (emitted + tail).replace(/\s+$/, "");
      tail = whole.slice(emitted.length);

      let actions: Actions = { chips: acc.next.slice(0, 3) };
      const cta = acc.cta ?? opts.defaultCta;
      if (cta !== undefined) actions.cta = cta;
      let reason: SafeWhy | null = state.why;
      if (reason === null && whole.replace(/[\s*_,.]/g, "") === "") {
        reason = "empty";
        acc.flags.add("empty");
      }
      if (reason !== null) {
        const safe = profile.safeReply(reason);
        actions = { chips: [...safe.chips] };
        if (safe.cta !== undefined) actions.cta = safe.cta;
        return {
          tail: "",
          replace: safe.text,
          why: reason,
          actions,
          sources: [],
          flags: [...acc.flags],
        };
      }
      return { tail, actions, sources: sourcesOf(whole, opts, profile), flags: [...acc.flags] };
    },
  };
}

/** The pages an answer stands on: those it links to, then the retrieved page; never the current one. */
function sourcesOf(text: string, opts: FilterOptions, profile: GuardProfile): Source[] {
  const out: Source[] = [];
  const push = (url: string, title?: string): void => {
    const page = profile.pages[url];
    if (page === undefined || url === opts.pagePath || out.some((s) => s.url === url)) return;
    out.push({ title: title ?? page, url });
  };
  for (const m of text.matchAll(/\]\((\/[^)\s]*)\)/g)) push(m[1] ?? "");
  if (opts.looking) push(opts.looking.url, opts.looking.title);
  return out.slice(0, 3);
}
