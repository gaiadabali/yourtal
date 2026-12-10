import type { Fact, Synonyms } from "./types";

/**
 * BM25 over the brand's facts (docs/32 §2.2). Built from LIVE facts only: a NOT_BUILT, LEGAL_HOLD or SIMULATED
 * fact is not in the index, so its text can never be retrieved into a prompt. k1 1.2, b 0.75; fields weighted
 * keywords 2, page title 1.4, text 1; an English stemmer and stopwords; the brand's synonyms at 0.6; the
 * visitor's current page x1.35; at most 3 hits per page.
 */

export interface Hit {
  readonly fact: Fact;
  readonly score: number;
}
export interface Retriever {
  readonly size: number;
  search(query: string, opts?: { k?: number; boostPage?: string }): Hit[];
}

const K1 = 1.2;
const B = 0.75;
const BOOST = 1.35;
const EXPANDED = 0.6;
const MAX_PER_PAGE = 3;

const STOP = new Set(
  (
    "a an the and or but if of to in on at by for with from as is are was were be been being am do does did " +
    "doing done have has had having i me my we our us you your yours he she it its they them their this that " +
    "these those there here what which who whom whose when where why how can could will would shall should " +
    "may might must not no yes so than then too very just also about into over out up down off any some such " +
    "much many more most other each both few all one s t im ive dont get got"
  ).split(/\s+/),
);

export function rawTokens(s: string): string[] {
  return s
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export function stem(w: string): string {
  if (w.length <= 3 || /^\d/.test(w)) return w;
  let s = w;
  if (s.endsWith("ies") && s.length > 4) s = `${s.slice(0, -3)}y`;
  else if (s.endsWith("sses")) s = s.slice(0, -2);
  else if (s.endsWith("s") && s.length > 3 && !/(ss|us|is)$/.test(s)) s = s.slice(0, -1);
  if (s.endsWith("ing") && s.length > 5) s = s.slice(0, -3);
  else if (s.endsWith("ed") && s.length > 4) s = s.slice(0, -2);
  if (s.endsWith("e") && s.length > 4) s = s.slice(0, -1);
  return s.replace(/z/g, "s");
}

export function tokenize(text: string): string[] {
  return rawTokens(text)
    .filter((t) => !STOP.has(t))
    .map(stem);
}

function expand(query: string, synonyms: readonly Synonyms[]): Map<string, number> {
  const raw = rawTokens(query);
  const terms = new Map<string, number>();
  for (const t of raw) if (!STOP.has(t)) terms.set(stem(t), 1);
  const joined = ` ${raw.join(" ")} `;
  const stemmed = ` ${raw.map(stem).join(" ")} `;
  for (const group of synonyms) {
    const hit = group.t.some((phrase) => {
      const p = rawTokens(phrase);
      return joined.includes(` ${p.join(" ")} `) || stemmed.includes(` ${p.map(stem).join(" ")} `);
    });
    if (!hit) continue;
    for (const t of group.x.flatMap(tokenize)) if (!terms.has(t)) terms.set(t, EXPANDED);
  }
  return terms;
}

export function createRetriever(
  facts: readonly Fact[],
  pages: Readonly<Record<string, string>>,
  synonyms: readonly Synonyms[] = [],
): Retriever {
  const live = facts.filter((f) => f.status === "LIVE");
  const postings = new Map<string, [number, number][]>();
  const lengths: number[] = [];
  live.forEach((fact, i) => {
    const tf = new Map<string, number>();
    let len = 0;
    const fields: [string, number][] = [
      [fact.keywords ?? "", 2],
      [pages[fact.page] ?? "", 1.4],
      [fact.text, 1],
    ];
    for (const [field, weight] of fields) {
      for (const t of tokenize(field)) {
        tf.set(t, (tf.get(t) ?? 0) + weight);
        len += weight;
      }
    }
    lengths.push(len);
    for (const [t, w] of tf) {
      const list = postings.get(t) ?? [];
      list.push([i, w]);
      postings.set(t, list);
    }
  });
  const n = live.length;
  const avg = n > 0 ? lengths.reduce((a, b) => a + b, 0) / n : 1;

  return {
    size: n,
    search(query, opts = {}) {
      const k = opts.k ?? 6;
      const scores = new Map<number, number>();
      for (const [t, w] of expand(query, synonyms)) {
        const list = postings.get(t);
        if (list === undefined) continue;
        const idf = Math.log(1 + (n - list.length + 0.5) / (list.length + 0.5));
        for (const [i, tf] of list) {
          const norm = K1 * (1 - B + (B * (lengths[i] ?? 0)) / avg);
          scores.set(i, (scores.get(i) ?? 0) + w * idf * ((tf * (K1 + 1)) / (tf + norm)));
        }
      }
      const all: Hit[] = [];
      for (const [i, s] of scores) {
        const fact = live[i];
        if (fact === undefined) continue;
        all.push({ fact, score: opts.boostPage === fact.page ? s * BOOST : s });
      }
      all.sort((a, b) => b.score - a.score || (a.fact.id < b.fact.id ? -1 : 1));
      const out: Hit[] = [];
      const perPage = new Map<string, number>();
      for (const h of all) {
        if (out.length >= k) break;
        const c = perPage.get(h.fact.page) ?? 0;
        if (c >= MAX_PER_PAGE) continue;
        perPage.set(h.fact.page, c + 1);
        out.push(h);
      }
      return out;
    },
  };
}
