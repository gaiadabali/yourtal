import { describe, expect, it } from "vitest";
import { createLog } from "./log";
import type { AnswerFields, Log } from "./log";

const DAY1 = Date.UTC(2026, 0, 1, 12, 0, 0);
const DAY2 = Date.UTC(2026, 0, 2, 12, 0, 0);
const IP = "203.0.113.9";
const SID = "123e4567-e89b-42d3-a456-426614174000";

const FIELDS: AnswerFields = {
  id: "a1b2c3",
  ip: IP,
  sessionId: SID,
  route: "model",
  intent: "question",
  flags: ["redacted"],
  page: "/help/",
  firstMs: 120,
  totalMs: 900,
};

interface SetupOptions {
  salt?: string;
  at?: number;
}

function setup(options: SetupOptions = {}): {
  log: Log;
  lines: string[];
  json: (i: number) => Record<string, unknown>;
} {
  const lines: string[] = [];
  const log = createLog({
    brand: "test",
    salt: options.salt ?? "salt-one",
    now: () => options.at ?? DAY1,
    write: (line) => {
      lines.push(line);
    },
  });
  const json = (i: number): Record<string, unknown> => {
    return JSON.parse(lines[i] ?? "null") as Record<string, unknown>;
  };
  return { log, lines, json };
}

function ipHash(fields: Partial<AnswerFields>, options: SetupOptions = {}): string {
  const { log, json } = setup(options);
  log.answer({ ...FIELDS, ...fields });
  return String(json(0)["ipH"]);
}

describe("answer line", () => {
  it("is one valid JSON line with the fixed fields", () => {
    const { log, lines, json } = setup();
    log.answer(FIELDS);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain("\n");
    const o = json(0);
    expect(o["svc"]).toBe("assistant");
    expect(o["brand"]).toBe("test");
    expect(o["ev"]).toBe("answer");
    expect(o["t"]).toBe("2026-01-01T12:00:00.000Z");
    expect(o["id"]).toBe("a1b2c3");
    expect(o["route"]).toBe("model");
    expect(o["intent"]).toBe("question");
    expect(o["flags"]).toEqual(["redacted"]);
    expect(o["page"]).toBe("/help/");
    expect(o["firstMs"]).toBe(120);
    expect(o["totalMs"]).toBe(900);
  });

  it("writes null for model, tokens and cost when absent, and no code", () => {
    const { log, json } = setup();
    log.answer(FIELDS);
    const o = json(0);
    expect(o["model"]).toBeNull();
    expect(o["tokensIn"]).toBeNull();
    expect(o["tokensOut"]).toBeNull();
    expect(o["cost"]).toBeNull();
    expect(o).not.toHaveProperty("code");
  });

  it("writes model, tokens, cost and code when given", () => {
    const { log, json } = setup();
    log.answer({
      ...FIELDS,
      model: "m",
      tokensIn: 5,
      tokensOut: 2,
      cost: 0.0001,
      code: "unavailable",
    });
    const o = json(0);
    expect(o["model"]).toBe("m");
    expect(o["tokensIn"]).toBe(5);
    expect(o["tokensOut"]).toBe(2);
    expect(o["cost"]).toBe(0.0001);
    expect(o["code"]).toBe("unavailable");
  });

  it("allows a null firstMs", () => {
    const { log, json } = setup();
    log.answer({ ...FIELDS, firstMs: null });
    expect(json(0)["firstMs"]).toBeNull();
  });

  it("hashes the IP and session id to 16 hex characters", () => {
    const { log, json } = setup();
    log.answer(FIELDS);
    expect(json(0)["ipH"]).toMatch(/^[0-9a-f]{16}$/);
    expect(json(0)["sidH"]).toMatch(/^[0-9a-f]{16}$/);
    expect(json(0)["ipH"]).toBe(log.hash(`ip:${IP}`));
    expect(json(0)["sidH"]).toBe(log.hash(`sid:${SID}`));
  });

  it("carries no raw IP, no session id and no visitor text", () => {
    const { log, lines, json } = setup();
    log.answer(FIELDS);
    expect(lines[0]).not.toContain(IP);
    expect(lines[0]).not.toContain(SID);
    const o = json(0);
    for (const key of ["text", "question", "answer", "content", "ua", "ip", "sessionId"]) {
      expect(o).not.toHaveProperty(key);
    }
  });

  it("never throws when the writer does", () => {
    const log = createLog({
      brand: "test",
      salt: "s",
      now: () => DAY1,
      write: () => {
        throw new Error("disk full");
      },
    });
    expect(() => {
      log.answer(FIELDS);
      log.error("x");
      log.info("y");
    }).not.toThrow();
  });
});

describe("hashing", () => {
  it("is stable for the same IP on the same UTC day", () => {
    expect(ipHash({})).toBe(ipHash({}, { at: DAY1 + 60_000 }));
  });

  it("changes on a different day", () => {
    expect(ipHash({}, { at: DAY1 })).not.toBe(ipHash({}, { at: DAY2 }));
  });

  it("changes with a different salt", () => {
    expect(ipHash({}, { salt: "salt-one" })).not.toBe(ipHash({}, { salt: "salt-two" }));
  });

  it("changes with a different IP", () => {
    expect(ipHash({ ip: "203.0.113.10" })).not.toBe(ipHash({ ip: IP }));
  });

  it("treats two IPv6 addresses in one /64 as one client", () => {
    const a = ipHash({ ip: "2001:db8:1:2::1" });
    const b = ipHash({ ip: "2001:db8:1:2:aaaa:bbbb:cccc:dddd" });
    const c = ipHash({ ip: "2001:db8:1:3::1" });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("hashes the session id on its own prefix", () => {
    const { log } = setup();
    expect(log.hash("ip:x")).not.toBe(log.hash("sid:x"));
  });
});

describe("error and info lines", () => {
  it("writes error lines with ev error, the message and the fields", () => {
    const { log, json } = setup();
    log.error("upstream failed", { code: "timeout", status: 504 });
    const o = json(0);
    expect(o["ev"]).toBe("error");
    expect(o["svc"]).toBe("assistant");
    expect(o["brand"]).toBe("test");
    expect(o["msg"]).toBe("upstream failed");
    expect(o["code"]).toBe("timeout");
    expect(o["status"]).toBe(504);
  });

  it("writes info lines with the given ev and fields", () => {
    const { log, json } = setup();
    log.info("started", { port: 3000, enabled: true });
    const o = json(0);
    expect(o["ev"]).toBe("started");
    expect(o["svc"]).toBe("assistant");
    expect(o["port"]).toBe(3000);
    expect(o["enabled"]).toBe(true);
    expect(o["t"]).toBe("2026-01-01T12:00:00.000Z");
  });

  it("works without fields", () => {
    const { log, json } = setup();
    log.error("plain");
    log.info("tick");
    expect(json(0)["ev"]).toBe("error");
    expect(json(1)["ev"]).toBe("tick");
  });
});
