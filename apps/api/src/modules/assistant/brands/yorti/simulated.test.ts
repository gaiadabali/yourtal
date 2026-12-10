import { describe, expect, it } from "vitest";
import { createHarness } from "../../core/harness";
import type { Fact } from "../../core/types";
import { FIXED_LINES } from "./canned";
import { FACTS, parseFacts } from "./facts";
import { fixedLineFor, yortiProfile } from "./profile";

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

describe("the real facts", () => {
  const statusOf = (id: string) => FACTS.find((f) => f.id === id)?.status;

  it("has cash, cash-out and deposit SIMULATED, and leaves the terms rows and the LEGAL_HOLD rows alone", () => {
    expect(statusOf("cash")).toBe("SIMULATED");
    expect(statusOf("cash-out")).toBe("SIMULATED");
    expect(statusOf("deposit")).toBe("SIMULATED");
    expect(statusOf("entries")).toBe("SIMULATED");
    // WP4-T8: the avatar's phone, P.O. Box and mail work on demo contacts (OD-10, OD-11).
    expect(statusOf("avatar-contact")).toBe("SIMULATED");
    expect(statusOf("avatar-mail")).toBe("SIMULATED");
    // WP2-T7: partner outlets (uplift from the campaign budget, settled to the outlet in demo money)
    // and trading (sales in demo cash, swaps) both work as a demo.
    expect(statusOf("wallet-2")).toBe("SIMULATED");
    expect(statusOf("trade")).toBe("SIMULATED");
    expect(statusOf("cash-out-help")).toBe("NOT_BUILT");
    // WP3-T8: a business's loyalty points are added on a demo partner ledger.
    expect(statusOf("loyalty")).toBe("SIMULATED");
    // Freebies, gifts, prizes and effortless wait for the owner's signature (APPROVED_ON) and the switch-on.
    for (const id of ["freebies", "gifts", "prizes", "effortless"]) {
      expect(statusOf(id), id).toBe("NOT_BUILT");
    }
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

  it("answers the cash, cash-out and deposit topics with the approved line", () => {
    const h = createHarness(yortiProfile);
    for (const q of [
      "Is the cash in my wallet real money?",
      "Can I cash out?",
      "Do businesses deposit cash?",
      "Is there a competition I can enter?",
      "Can my avatar get a phone number or P.O. Box?",
    ]) {
      const plan = h.plan(ask(q));
      expect(plan.kind, q).toBe("canned");
      if (plan.kind === "canned") expect(plan.text, q).toBe(FIXED_LINES["simulated"]?.text);
    }
  });
});
