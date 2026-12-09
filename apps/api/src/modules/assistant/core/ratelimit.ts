/**
 * In-memory limits for the assistant (docs/32 §2.5). Per client 6 a minute, 40 an hour, 150 a day, an IPv6
 * client counted by its /64; per session 60; a global budget of model answers per UTC day, then "busy" (fixed
 * lines never spend it); and a cap on streams open at once. A refused per-client hit is never recorded, so a
 * blocked visitor recovers as the window slides; a session over its cap stays blocked until it is idle a day.
 *
 * In memory on purpose: this protects a model budget, not an account, and the API is one process. Counters
 * reset on restart, which is why the OpenRouter credit cap is the real ceiling. At most `maxKeys` clients and
 * sessions are tracked; past that the oldest is forgotten (never all of them at once, which would let a flood
 * of new addresses reset everyone's limits).
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const IP_WINDOWS: readonly (readonly [number, number])[] = [
  [6, MIN],
  [40, HOUR],
  [150, DAY],
];

export type ChatHit =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: "rate_limited" | "busy"; readonly retryAfterMs: number };

export interface Limiter {
  /**
   * Every message, canned or not: the per-client windows and the per-session cap. A session over its cap is
   * refused with `retryAfterMs` = one day, and stays refused until a full day passes with no attempt from it
   * (each refused attempt restarts that day), so the hint is exact for a client that waits it out.
   */
  hitChat(ip: string, sessionId: string): ChatHit;
  /** Only before a model call: one answer from the day's global budget, or `busy` until the next UTC day. */
  spendDaily(): ChatHit;
  /** Takes a stream slot; false when `maxConcurrent` are open. Every true must be paired with `release`. */
  acquire(): boolean;
  release(): void;
  readonly active: number;
  size(): { ips: number; sessions: number };
  stop(): void;
}

export interface LimiterOptions {
  readonly now?: () => number;
  readonly dailyLimit: number;
  readonly maxConcurrent: number;
  readonly maxKeys?: number;
  readonly sessionLimit?: number;
  /** 0 disables the sweep timer. */
  readonly sweepMs?: number;
}

function expandV6(address: string): string[] | null {
  const [head = "", tail, extra] = address.split("::");
  if (extra !== undefined) return null;
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const fill = tail === undefined ? 0 : 8 - left.length - right.length;
  if (fill < 0) return null;
  const groups = [...left, ...Array.from({ length: fill }, () => "0"), ...right];
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return null;
  return groups.map((g) => g.toLowerCase().padStart(4, "0"));
}

/** The client a limit counts: an IPv4 address, or an IPv6 /64 (one home or phone network). */
export function limiterKey(ip: string): string {
  const raw =
    ip
      .trim()
      .replace(/^\[|\]$/g, "")
      .split("%")[0] ?? "";
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(raw);
  if (mapped?.[1] !== undefined) return mapped[1];
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw)) return raw;
  const groups = raw.includes(":") ? expandV6(raw) : null;
  return groups ? `${groups.slice(0, 4).join(":")}::/64` : `other:${raw.slice(0, 64)}`;
}

export function createLimiter(options: LimiterOptions): Limiter {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 50_000;
  const sessionLimit = options.sessionLimit ?? 60;
  const ips = new Map<string, number[]>();
  const sessions = new Map<string, { count: number; last: number }>();
  let globalDay = "";
  let globalCount = 0;
  let active = 0;

  const prune = (arr: number[], t: number, span: number): void => {
    let i = 0;
    while (i < arr.length && (arr[i] ?? 0) <= t - span) i++;
    if (i > 0) arr.splice(0, i);
  };
  const waitFor = (arr: readonly number[], t: number, limit: number, span: number): number => {
    const inWindow = arr.filter((x) => x > t - span);
    if (inWindow.length < limit) return 0;
    return (inWindow[inWindow.length - limit] ?? t) + span - t;
  };
  function touch<V>(map: Map<string, V>, key: string, make: () => V): V {
    let v = map.get(key);
    if (v === undefined) v = make();
    else map.delete(key);
    map.set(key, v);
    while (map.size > maxKeys) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    return v;
  }
  const utcDay = (t: number): string => new Date(t).toISOString().slice(0, 10);
  const nextUtcMidnight = (t: number): number => {
    const d = new Date(t);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  };

  const sweep = (): void => {
    const t = now();
    for (const [k, arr] of ips) {
      prune(arr, t, DAY);
      if (arr.length === 0) ips.delete(k);
    }
    for (const [k, s] of sessions) if (t - s.last > DAY) sessions.delete(k);
  };
  const sweepMs = options.sweepMs ?? 10 * MIN;
  const timer = sweepMs > 0 ? setInterval(sweep, sweepMs) : null;
  timer?.unref();

  return {
    hitChat(ip, sessionId) {
      const t = now();
      const key = limiterKey(ip);
      const arr = ips.get(key) ?? [];
      prune(arr, t, DAY);
      let wait = 0;
      for (const [limit, span] of IP_WINDOWS) wait = Math.max(wait, waitFor(arr, t, limit, span));
      if (wait > 0) return { ok: false, code: "rate_limited", retryAfterMs: wait };
      const known = sessions.get(sessionId);
      // Expired on read, not only by the sweep, so a session idle for a full day is fresh again on time.
      if (known !== undefined && t - known.last >= DAY) sessions.delete(sessionId);
      const session = sessions.get(sessionId);
      if (session !== undefined && session.count >= sessionLimit) {
        // A refused attempt counts as activity: the session stays blocked until it has been idle for a day,
        // and moves to the newest end so the oldest-first cleanup does not forget a live blocked session.
        touch(sessions, sessionId, () => session).last = t;
        return { ok: false, code: "rate_limited", retryAfterMs: DAY };
      }
      arr.push(t);
      touch(ips, key, () => arr);
      const s = touch(sessions, sessionId, () => ({ count: 0, last: t }));
      s.count++;
      s.last = t;
      return { ok: true };
    },
    spendDaily() {
      const t = now();
      const day = utcDay(t);
      if (day !== globalDay) {
        globalDay = day;
        globalCount = 0;
      }
      if (globalCount >= options.dailyLimit) {
        return { ok: false, code: "busy", retryAfterMs: nextUtcMidnight(t) - t };
      }
      globalCount++;
      return { ok: true };
    },
    acquire() {
      if (active >= options.maxConcurrent) return false;
      active++;
      return true;
    },
    release() {
      active = Math.max(0, active - 1);
    },
    get active() {
      return active;
    },
    size: () => ({ ips: ips.size, sessions: sessions.size }),
    stop: () => {
      if (timer) clearInterval(timer);
    },
  };
}
