/**
 * `pnpm --filter api assistant:report <log file> [YYYY-MM-DD]` (plan A5): one day's answers from the assistant's
 * log lines, by default yesterday (UTC). Reads only what log.ts writes: counts, cost, latency and guard flags,
 * never any text. Lines that are not the assistant's (other app output, pm2 prefixes) are skipped.
 */

export interface DayReport {
  readonly day: string;
  readonly answers: number;
  readonly byRoute: Readonly<Record<string, number>>;
  readonly limited: Readonly<Record<string, number>>;
  readonly flags: Readonly<Record<string, number>>;
  /** OpenRouter `usage.cost`, USD. */
  readonly costUsd: number;
  readonly tokensIn: number;
  readonly tokensOut: number;
  /** Median time to the first token or piece, ms, over answers that had one. */
  readonly medianFirstMs: number | null;
  readonly visitors: number;
}

const bump = (m: Record<string, number>, k: string): void => {
  m[k] = (m[k] ?? 0) + 1;
};
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function yesterday(now: number): string {
  return new Date(now - 86_400_000).toISOString().slice(0, 10);
}

export function summarise(lines: Iterable<string>, day: string): DayReport {
  const byRoute: Record<string, number> = {};
  const limited: Record<string, number> = {};
  const flags: Record<string, number> = {};
  const firsts: number[] = [];
  const visitors = new Set<string>();
  let answers = 0;
  let costUsd = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  for (const raw of lines) {
    const start = raw.indexOf("{");
    if (start < 0) continue;
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(raw.slice(start)) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (obj["svc"] !== "assistant" || obj["ev"] !== "answer") continue;
    if (typeof obj["t"] !== "string" || !obj["t"].startsWith(day)) continue;
    answers++;
    const route = typeof obj["route"] === "string" ? obj["route"] : "unknown";
    bump(byRoute, route);
    if (route === "limited")
      bump(limited, typeof obj["code"] === "string" ? obj["code"] : "unknown");
    if (Array.isArray(obj["flags"])) {
      for (const f of obj["flags"]) if (typeof f === "string") bump(flags, f);
    }
    costUsd += num(obj["cost"]);
    tokensIn += num(obj["tokensIn"]);
    tokensOut += num(obj["tokensOut"]);
    if (typeof obj["firstMs"] === "number") firsts.push(obj["firstMs"]);
    if (typeof obj["ipH"] === "string") visitors.add(obj["ipH"]);
  }
  firsts.sort((a, b) => a - b);
  const mid = firsts[Math.floor(firsts.length / 2)];
  return {
    day,
    answers,
    byRoute,
    limited,
    flags,
    costUsd: Math.round(costUsd * 1e6) / 1e6,
    tokensIn,
    tokensOut,
    medianFirstMs: mid ?? null,
    visitors: visitors.size,
  };
}

export function formatReport(r: DayReport): string {
  const list = (m: Readonly<Record<string, number>>): string =>
    Object.entries(m)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${String(v)}`)
      .join(", ") || "none";
  return [
    `YORTI answers on ${r.day} (UTC)`,
    `answers: ${String(r.answers)} from ${String(r.visitors)} visitors (hashed per day)`,
    `routes: ${list(r.byRoute)}`,
    `limited (429s): ${list(r.limited)}`,
    `guard flags: ${list(r.flags)}`,
    `cost: USD ${r.costUsd.toFixed(4)}, tokens in ${String(r.tokensIn)}, out ${String(r.tokensOut)}`,
    `median first piece: ${r.medianFirstMs === null ? "n/a" : `${String(r.medianFirstMs)} ms`}`,
  ].join("\n");
}
