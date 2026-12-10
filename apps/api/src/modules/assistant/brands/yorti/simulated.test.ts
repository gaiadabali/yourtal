import { describe, expect, it } from "vitest";
import { createHarness } from "../../core/harness";
import type { Fact } from "../../core/types";
import { FOREIGN_NAMES, SCALE_WORDS } from "../../core/output-rules";
import { FIXED_LINES } from "./canned";
import { FACTS, FLAG_GATES, SWITCHED_ON, parseFacts } from "./facts";
import { fixedLineFor, yortiProfile } from "./profile";
import { BANNED_COPY } from "./site";

/** WP1-T11: the SIMULATED status, and the one approved line a SIMULATED fact is answered with. */

const REQUEST = {
  sessionId: "0b7e6f1e-2f5c-4c1e-9a77-7d9f3b1f2a10",
  page: { path: "/" },
  hp: "",
};
const ask = (q: string) => ({ ...REQUEST, messages: [{ role: "user" as const, content: q }] });

describe("fact statuses", () => {
  const row = (status: string) => `x | ${status} | L1 | home | - | - | Text.`;

  it.each(["LIVE", "NOT_BUILT", "LEGAL_HOLD", "SIMULATED"])("accepts %s", (status) => {
    expect(parseFacts(row(status))[0]?.status).toBe(status);
  });

  it.each(["live", "Simulated", "DEMO", "PARTIAL", "BUILT", ""])("rejects %j", (status) => {
    expect(() => parseFacts(row(status))).toThrow(/no status/);
  });

  it("never lets a SIMULATED row carry an owner approval", () => {
    expect(() => parseFacts(row("SIMULATED"), { "2026-12-09": ["x"] })).toThrow(
      /SIMULATED, so it cannot/,
    );
  });
});

describe("a SIMULATED fact's approved line", () => {
  const line = FIXED_LINES["simulated"];

  it("says it works in the app as a demo, with no real money or post, and is not fully live", () => {
    expect(line?.text).toMatch(/works as a demo/);
    expect(line?.text).toMatch(/no real money or post/);
    expect(line?.text).toMatch(/isn't fully live/);
  });

  // The mechanism, against a table that does not depend on which rows are flipped today.
  const table = [
    "cash | SIMULATED | L1 | home | - | - | Cash.",
    "cash-out | NOT_BUILT | L2 | home | - | - | Cash out.",
    "deposit | SIMULATED | L3 | business | - | - | Deposit.",
  ].join("\n");
  const facts: readonly Fact[] = parseFacts(table);
  const harness = createHarness({
    ...yortiProfile,
    facts,
    fixedLine: fixedLineFor(facts),
  });

  it("answers a SIMULATED topic with that line, with no model call", () => {
    for (const q of ["Is the cash in my wallet real money?", "Is unspent cash refunded?"]) {
      const plan = harness.plan(ask(q));
      expect(plan.kind, q).toBe("canned");
      if (plan.kind === "canned") expect(plan.text, q).toBe(line?.text);
    }
  });

  it("keeps the neutral held line for a topic whose fact is not SIMULATED", () => {
    const plan = harness.plan(ask("Can I cash out?"));
    expect(plan.kind).toBe("canned");
    if (plan.kind === "canned") {
      expect(plan.text).toBe(FIXED_LINES["cashOut"]?.text);
      expect(plan.text).not.toBe(line?.text);
    }
  });

  it("never gives the model a SIMULATED fact's text", () => {
    const plan = createHarness({ ...yortiProfile, facts }).plan(ask("What is YourTal?"));
    if (plan.kind === "llm") {
      const context = plan.messages.map((m) => m.content).join("\n");
      for (const f of facts) expect(context).not.toContain(f.text);
    }
  });
});

describe("the real facts, with every new switch at its default (off)", () => {
  const statusOf = (id: string) => FACTS.find((f) => f.id === id)?.status;
  const SIXTEEN = [
    "cash",
    "cash-out",
    "cash-out-help",
    "wallet-2",
    "trade",
    "wallet-terms",
    "loyalty",
    "freebies",
    "prizes",
    "entries",
    "gifts",
    "effortless",
    "avatar-contact",
    "avatar-mail",
    "channels",
    "deposit",
  ];

  it("has cash, cash-out, trading and deposit SIMULATED: they work as demo money on the switch the host has on", () => {
    for (const id of ["cash", "cash-out", "trade", "deposit"]) {
      expect(statusOf(id), id).toBe("SIMULATED");
    }
  });

  it("keeps every feature behind a switch that is off at NOT_BUILT, answered by the neutral line", () => {
    for (const id of [
      "wallet-2",
      "loyalty",
      "freebies",
      "prizes",
      "entries",
      "gifts",
      "effortless",
      "avatar-contact",
      "avatar-mail",
      "channels",
    ]) {
      expect(statusOf(id), id).toBe("NOT_BUILT");
    }
  });

  it("leaves the wallet terms rows and the LEGAL_HOLD rows held", () => {
    expect(statusOf("cash-out-help")).toBe("NOT_BUILT");
    expect(statusOf("wallet-terms")).toBe("NOT_BUILT");
    expect(FACTS.filter((f) => f.status === "LEGAL_HOLD").map((f) => f.id)).toEqual([
      "levels",
      "groups-only",
      "no-sell",
      "guarantee",
      "deepest",
      "budget-stop",
    ]);
  });

  it("names the switches of all sixteen, and calls a row SIMULATED only when every switch is on", () => {
    expect(Object.keys(FLAG_GATES).sort()).toEqual([...SIXTEEN].sort());
    for (const f of FACTS.filter((x) => x.status === "SIMULATED")) {
      for (const gate of FLAG_GATES[f.id] ?? ["no entry in FLAG_GATES"]) {
        expect(SWITCHED_ON, `${f.id} is SIMULATED but ${gate} is not switched on`).toContain(gate);
      }
    }
  });

  it("gives no approval to any of the sixteen", () => {
    for (const id of SIXTEEN) expect(FACTS.find((f) => f.id === id)?.approvedOn, id).toBeNull();
  });

  it("says demo plainly in every SIMULATED row, and keeps the website's rules", () => {
    const simulated = FACTS.filter((f) => f.status === "SIMULATED");
    expect(simulated.map((f) => f.id).sort()).toEqual(["cash", "cash-out", "deposit", "trade"]);
    for (const f of simulated) {
      expect(f.text, f.id).toMatch(/\bdemo\b/i);
      expect(f.text, f.id).not.toMatch(/\$/);
      expect(f.text, f.id).not.toMatch(/[—―]/);
      expect(f.text, f.id).not.toMatch(SCALE_WORDS);
      for (const re of [...BANNED_COPY, ...FOREIGN_NAMES]) expect(f.text, f.id).not.toMatch(re);
    }
  });

  it("calls demo money demo, never real, in the SIMULATED rows that talk of money", () => {
    for (const id of ["cash", "cash-out", "trade", "deposit"]) {
      const text = FACTS.find((f) => f.id === id)?.text ?? "";
      expect(text, id).not.toMatch(/\bguarantee|\binstant|\bwhenever\b|\bsoon\b/i);
    }
    expect(FACTS.find((f) => f.id === "cash")?.text).toMatch(/no real money moves/);
    expect(FACTS.find((f) => f.id === "cash-out")?.text).toMatch(
      /nothing is paid into a real bank/,
    );
    expect(FACTS.find((f) => f.id === "trade")?.text).toMatch(/No real money moves/);
    expect(FACTS.find((f) => f.id === "deposit")?.text).toMatch(/nothing is charged/);
  });

  const neutral = (key: string) => FIXED_LINES[key]?.text;

  it("answers the SIMULATED topics with the approved demo line", () => {
    const h = createHarness(yortiProfile);
    for (const q of [
      "Is the cash in my wallet real money?",
      "Can I cash out?",
      "Do businesses deposit cash?",
      "Can I trade or sell my rewards?",
    ]) {
      const plan = h.plan(ask(q));
      expect(plan.kind, q).toBe("canned");
      if (plan.kind === "canned") expect(plan.text, q).toBe(FIXED_LINES["simulated"]?.text);
    }
  });

  it("answers the topics behind a switch that is off with the neutral line, never the demo line", () => {
    const h = createHarness(yortiProfile);
    const cases: [string, string][] = [
      ["Is each dollar worth $2?", "wallet2"],
      ["Can I spend at partner outlets?", "wallet2"],
      ["Is there a competition I can enter?", "competitions"],
      ["Can my avatar get a phone number or P.O. Box?", "avatarContact"],
      ["Do I get freebies or loyalty points?", "baskets"],
      ["Are there instant gifts or a prize vault?", "baskets"],
    ];
    for (const [q, key] of cases) {
      const plan = h.plan(ask(q));
      expect(plan.kind, q).toBe("canned");
      if (plan.kind === "canned") {
        expect(plan.text, q).toBe(neutral(key));
        expect(plan.text, q).not.toBe(FIXED_LINES["simulated"]?.text);
      }
    }
  });

  it("flips a topic to the demo line only when every row behind it is SIMULATED", () => {
    const row = (id: string, status: string) => `${id} | ${status} | L1 | home | - | - | Demo.`;
    const flipped = (ids: string[], status: string) => {
      const facts = parseFacts(ids.map((id) => row(id, status)).join("\n"));
      return createHarness({ ...yortiProfile, facts, fixedLine: fixedLineFor(facts) });
    };
    const baskets = ["loyalty", "freebies", "prizes", "gifts", "effortless"];
    const q = "Do I get freebies or loyalty points?";
    const all = flipped(baskets, "SIMULATED").plan(ask(q));
    expect(all.kind === "canned" && all.text).toBe(FIXED_LINES["simulated"]?.text);
    const some = flipped(baskets.slice(0, 4), "SIMULATED").plan(ask(q));
    expect(some.kind === "canned" && some.text).toBe(FIXED_LINES["baskets"]?.text);
    const outlets = flipped(["wallet-2"], "SIMULATED").plan(ask("Is each dollar worth $2?"));
    expect(outlets.kind === "canned" && outlets.text).toBe(FIXED_LINES["simulated"]?.text);
  });
});
