import { afterEach, describe, expect, it } from "vitest";
import { createLimiter, limiterKey } from "./ratelimit";
import type { ChatHit, Limiter, LimiterOptions } from "./ratelimit";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 0, 1, 12, 0, 0);

let clock = START;
const open: Limiter[] = [];

function make(options: Partial<LimiterOptions> = {}): Limiter {
  const limiter = createLimiter({
    now: () => clock,
    sweepMs: 0,
    dailyLimit: 10_000,
    maxConcurrent: 2,
    ...options,
  });
  open.push(limiter);
  return limiter;
}

function blocked(hit: ChatHit): { code: string; retryAfterMs: number } {
  if (hit.ok) throw new Error("expected a refused hit");
  return { code: hit.code, retryAfterMs: hit.retryAfterMs };
}

afterEach(() => {
  for (const l of open.splice(0)) l.stop();
  clock = START;
});

describe("limiterKey", () => {
  it("keeps an IPv4 address", () => {
    expect(limiterKey("203.0.113.9")).toBe("203.0.113.9");
  });

  it("unwraps an IPv4-mapped IPv6 address", () => {
    expect(limiterKey("::ffff:1.2.3.4")).toBe("1.2.3.4");
  });

  it("reduces an IPv6 address to its /64", () => {
    expect(limiterKey("2001:db8:1:2::1")).toBe("2001:0db8:0001:0002::/64");
    expect(limiterKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("2001:0db8:0001:0002::/64");
    expect(limiterKey("[2001:DB8:1:2::9]")).toBe("2001:0db8:0001:0002::/64");
  });

  it("drops an IPv6 zone id", () => {
    expect(limiterKey("fe80::1%eth0")).toBe("fe80:0000:0000:0000::/64");
  });

  it("gives a different key to a different /64", () => {
    expect(limiterKey("2001:db8:1:3::1")).not.toBe(limiterKey("2001:db8:1:2::1"));
  });

  it("prefixes anything unparseable with other:", () => {
    expect(limiterKey("not an ip")).toBe("other:not an ip");
    expect(limiterKey("1:2:3:4:5:6:7:8:9").startsWith("other:")).toBe(true);
  });
});

describe("per-client windows", () => {
  it("allows 6 a minute, then rate_limited with a wait", () => {
    const l = make();
    for (let i = 0; i < 6; i++) expect(l.hitChat("1.1.1.1", "s1")).toEqual({ ok: true });
    const b = blocked(l.hitChat("1.1.1.1", "s1"));
    expect(b.code).toBe("rate_limited");
    expect(b.retryAfterMs).toBe(MIN);
  });

  it("allows again once the minute has passed", () => {
    const l = make();
    for (let i = 0; i < 6; i++) l.hitChat("1.1.1.1", "s1");
    const { retryAfterMs } = blocked(l.hitChat("1.1.1.1", "s1"));
    clock += retryAfterMs;
    expect(l.hitChat("1.1.1.1", "s1")).toEqual({ ok: true });
  });

  it("does not record a refused hit", () => {
    const l = make();
    for (let i = 0; i < 6; i++) l.hitChat("1.1.1.1", "s1");
    clock += 30_000;
    blocked(l.hitChat("1.1.1.1", "s1"));
    clock += 30_001;
    expect(l.hitChat("1.1.1.1", "s1")).toEqual({ ok: true });
  });

  it("counts different clients separately", () => {
    const l = make();
    for (let i = 0; i < 6; i++) l.hitChat("1.1.1.1", `a${String(i)}`);
    expect(l.hitChat("2.2.2.2", "b")).toEqual({ ok: true });
  });

  it("makes two IPv6 addresses in one /64 share the budget", () => {
    const l = make();
    for (let i = 0; i < 3; i++) l.hitChat("2001:db8:1:2::1", `a${String(i)}`);
    for (let i = 0; i < 3; i++) l.hitChat("2001:db8:1:2:ffff::2", `b${String(i)}`);
    expect(blocked(l.hitChat("2001:db8:1:2::3", "c")).code).toBe("rate_limited");
    expect(l.hitChat("2001:db8:1:3::1", "d")).toEqual({ ok: true });
  });

  it("allows 40 an hour", () => {
    const l = make();
    for (let i = 0; i < 40; i++) {
      expect(l.hitChat("1.1.1.1", `s${String(i)}`)).toEqual({ ok: true });
      if (i % 6 === 5) clock += MIN + 1000;
    }
    clock += MIN + 1000;
    const b = blocked(l.hitChat("1.1.1.1", "s-over"));
    expect(b.code).toBe("rate_limited");
    expect(b.retryAfterMs).toBeGreaterThan(0);
    expect(b.retryAfterMs).toBeLessThanOrEqual(HOUR);
    clock += b.retryAfterMs;
    expect(l.hitChat("1.1.1.1", "s-after")).toEqual({ ok: true });
  });

  it("allows 150 a day", () => {
    const l = make();
    const spacing = 91_000;
    for (let i = 0; i < 150; i++) {
      expect(l.hitChat("1.1.1.1", `s${String(i)}`)).toEqual({ ok: true });
      clock += spacing;
    }
    const b = blocked(l.hitChat("1.1.1.1", "s-over"));
    expect(b.code).toBe("rate_limited");
    expect(b.retryAfterMs).toBeGreaterThan(HOUR);
    expect(b.retryAfterMs).toBeLessThanOrEqual(DAY);
    clock += b.retryAfterMs;
    expect(l.hitChat("1.1.1.1", "s-after")).toEqual({ ok: true });
  });
});

describe("session cap", () => {
  it("refuses past sessionLimit even from different IPs", () => {
    const l = make({ sessionLimit: 3 });
    expect(l.hitChat("1.1.1.1", "same")).toEqual({ ok: true });
    expect(l.hitChat("2.2.2.2", "same")).toEqual({ ok: true });
    expect(l.hitChat("3.3.3.3", "same")).toEqual({ ok: true });
    const b = blocked(l.hitChat("4.4.4.4", "same"));
    expect(b.code).toBe("rate_limited");
    expect(b.retryAfterMs).toBe(DAY);
    expect(l.hitChat("4.4.4.4", "other")).toEqual({ ok: true });
  });

  it("defaults to 60 per session", () => {
    const l = make();
    for (let i = 0; i < 60; i++) {
      expect(l.hitChat(`10.0.0.${String(i)}`, "same")).toEqual({ ok: true });
    }
    expect(blocked(l.hitChat("10.0.1.0", "same")).code).toBe("rate_limited");
  });
});

describe("global daily cap", () => {
  it("spends the budget only through spendDaily, answers busy past it, and resets on the next UTC day", () => {
    const l = make({ dailyLimit: 3 });
    // Per-client hits (every message, fixed lines included) never touch the global budget.
    for (let i = 0; i < 5; i++) {
      expect(l.hitChat(`10.0.0.${String(i)}`, `s${String(i)}`)).toEqual({ ok: true });
    }
    for (let i = 0; i < 3; i++) expect(l.spendDaily()).toEqual({ ok: true });
    const b = blocked(l.spendDaily());
    expect(b.code).toBe("busy");
    expect(b.retryAfterMs).toBe(12 * HOUR);
    expect(l.hitChat("10.0.0.9", "s9")).toEqual({ ok: true });
    clock += b.retryAfterMs;
    expect(new Date(clock).toISOString().slice(0, 10)).toBe("2026-01-02");
    expect(l.spendDaily()).toEqual({ ok: true });
  });
});

describe("a blocked session", () => {
  const fill = (l: Limiter): void => {
    for (let i = 0; i < 3; i++) {
      expect(l.hitChat(`10.0.0.${String(i)}`, "s")).toEqual({ ok: true });
    }
  };

  it("is free again after a full idle day, exactly as retryAfterMs says", () => {
    const l = make({ sessionLimit: 3 });
    fill(l);
    const b = blocked(l.hitChat("10.0.1.1", "s"));
    expect(b.retryAfterMs).toBe(DAY);
    clock += b.retryAfterMs;
    expect(l.hitChat("10.0.1.3", "s")).toEqual({ ok: true });
  });

  it("stays blocked while it keeps trying: each refused attempt restarts the idle day", () => {
    const l = make({ sessionLimit: 3 });
    fill(l);
    for (let i = 0; i < 4; i++) {
      clock += 20 * HOUR;
      expect(blocked(l.hitChat(`10.0.2.${String(i)}`, "s")).code).toBe("rate_limited");
    }
  });

  it("is not the first thing the oldest-first cleanup forgets", () => {
    const l = make({ sessionLimit: 3, maxKeys: 3 });
    fill(l);
    l.hitChat("10.0.3.1", "a");
    l.hitChat("10.0.3.2", "b");
    // A refused attempt makes the blocked session the newest again.
    expect(blocked(l.hitChat("10.0.3.3", "s")).code).toBe("rate_limited");
    l.hitChat("10.0.3.4", "c");
    expect(blocked(l.hitChat("10.0.3.5", "s")).code).toBe("rate_limited");
  });
});

describe("concurrency", () => {
  it("hands out maxConcurrent slots and takes them back on release", () => {
    const l = make({ maxConcurrent: 2 });
    expect(l.active).toBe(0);
    expect(l.acquire()).toBe(true);
    expect(l.acquire()).toBe(true);
    expect(l.active).toBe(2);
    expect(l.acquire()).toBe(false);
    expect(l.active).toBe(2);
    l.release();
    expect(l.active).toBe(1);
    expect(l.acquire()).toBe(true);
    expect(l.active).toBe(2);
  });

  it("never goes below zero", () => {
    const l = make();
    l.release();
    l.release();
    expect(l.active).toBe(0);
    expect(l.acquire()).toBe(true);
    expect(l.active).toBe(1);
  });
});

describe("maxKeys", () => {
  it("keeps the tracked clients and sessions bounded", () => {
    const l = make({ maxKeys: 3 });
    for (let i = 0; i < 10; i++) {
      expect(l.hitChat(`10.0.0.${String(i)}`, `s${String(i)}`)).toEqual({ ok: true });
    }
    const size = l.size();
    expect(size.ips).toBeLessThanOrEqual(3);
    expect(size.sessions).toBeLessThanOrEqual(3);
    expect(size.ips).toBe(3);
  });

  it("forgets the oldest client first, not everyone", () => {
    const l = make({ maxKeys: 2 });
    for (let i = 0; i < 6; i++) l.hitChat("1.1.1.1", `a${String(i)}`);
    l.hitChat("2.2.2.2", "b0");
    l.hitChat("3.3.3.3", "c0");
    expect(l.size().ips).toBe(2);
    expect(l.hitChat("1.1.1.1", "a-new")).toEqual({ ok: true });
  });
});
