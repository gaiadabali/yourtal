import { describe, expect, it } from "vitest";
import { createLog } from "./log";
import { formatReport, summarise, yesterday } from "./report";

describe("assistant:report", () => {
  it("summarises one UTC day of answer lines and skips everything else", () => {
    const lines: string[] = [];
    let t = Date.parse("2026-12-08T10:00:00Z");
    const log = createLog({
      brand: "yorti",
      salt: "test-only-salt",
      now: () => t,
      write: (l) => lines.push(l),
    });
    const base = {
      id: "a",
      sessionId: "s",
      page: "/",
      flags: [] as string[],
      firstMs: 300,
      totalMs: 900,
    };
    log.answer({
      ...base,
      ip: "203.0.113.7",
      route: "model",
      intent: "question",
      cost: 0.0002,
      tokensIn: 100,
      tokensOut: 20,
      model: "m",
    });
    log.answer({
      ...base,
      ip: "203.0.113.7",
      route: "filtered",
      intent: "question",
      flags: ["dash"],
      firstMs: 500,
    });
    log.answer({
      ...base,
      ip: "198.51.100.9",
      route: "limited",
      intent: "rate_limited",
      code: "rate_limited",
      firstMs: null,
    });
    log.info("off", { missing: "YT_ASSISTANT_DRIVER" });
    t = Date.parse("2026-12-09T01:00:00Z");
    log.answer({ ...base, ip: "203.0.113.7", route: "model", intent: "question", cost: 1 });
    lines.push("not json", '2026-12-08T10:00:00: {"svc":"other","ev":"answer"}');

    const r = summarise(lines, "2026-12-08");
    expect(r).toMatchObject({
      answers: 3,
      byRoute: { model: 1, filtered: 1, limited: 1 },
      limited: { rate_limited: 1 },
      flags: { dash: 1 },
      costUsd: 0.0002,
      tokensIn: 100,
      tokensOut: 20,
      medianFirstMs: 500,
      visitors: 2,
    });
    expect(formatReport(r)).toContain("limited (429s): rate_limited 1");
  });

  it("defaults to yesterday, UTC", () => {
    expect(yesterday(Date.parse("2026-12-09T00:30:00Z"))).toBe("2026-12-08");
  });
});
