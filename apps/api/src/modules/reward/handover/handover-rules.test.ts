import { describe, expect, it } from "vitest";
import {
  allowedMethods,
  checkClaim,
  checkPickup,
  checkReceived,
  competitionIdOf,
  isLiveClaim,
  prizeWithBusinessRef,
  sentTransition,
  useOutcome,
  type HoldingFacts,
} from "./handover-rules";

const NOW = new Date("2026-12-10T10:00:00Z");
const LATER = new Date("2026-12-20T10:00:00Z");
const EARLIER = new Date("2026-12-01T10:00:00Z");

const facts = (over: Partial<HoldingFacts> = {}): HoldingFacts => ({
  id: "h1",
  kind: "freebie",
  state: "ready",
  expiresAt: LATER,
  externalRef: "basket:abc:1",
  campaignId: "c1",
  lineNo: 1,
  basketMethods: ["counter"],
  competitionMethods: null,
  claimStep: null,
  ...over,
});

describe("allowedMethods", () => {
  it("uses the basket line's ways for a basket holding", () => {
    expect(allowedMethods(facts({ basketMethods: ["counter", "email"] }))).toEqual([
      "counter",
      "email",
    ]);
  });

  it("uses the competition's ways for a competition prize, not the line's", () => {
    const prize = facts({
      kind: "prize",
      externalRef: "competition-prize:comp-1",
      campaignId: null,
      lineNo: null,
      basketMethods: null,
      competitionMethods: ["post"],
    });
    expect(allowedMethods(prize)).toEqual(["post"]);
    expect(competitionIdOf(prize.externalRef)).toBe("comp-1");
  });

  it("is the counter only when nothing is recorded, or the stored value is not recognised", () => {
    expect(allowedMethods(facts({ campaignId: null, lineNo: null, basketMethods: null }))).toEqual([
      "counter",
    ]);
    expect(allowedMethods(facts({ basketMethods: ["fax"] }))).toEqual(["counter"]);
    expect(allowedMethods(facts({ basketMethods: [] }))).toEqual(["counter"]);
  });
});

describe("checkPickup", () => {
  it("allows an open item whose business allows the counter and that has no live claim", () => {
    expect(checkPickup(facts(), null, NOW)).toBeNull();
    expect(checkPickup(facts(), "cancelled", NOW)).toBeNull();
  });

  it("refuses a used, expired, past-date or wrong-kind item", () => {
    expect(checkPickup(facts({ state: "used" }), null, NOW)).toBe("holding_not_open");
    expect(checkPickup(facts({ state: "expired" }), null, NOW)).toBe("holding_not_open");
    expect(checkPickup(facts({ expiresAt: EARLIER }), null, NOW)).toBe("holding_not_open");
    expect(checkPickup(facts({ kind: "business_points" }), null, NOW)).toBe("holding_not_open");
    expect(checkPickup(facts({ kind: "competition_entry" }), null, NOW)).toBe("holding_not_open");
  });

  it("needs the counter to be allowed", () => {
    expect(checkPickup(facts({ basketMethods: ["post"] }), null, NOW)).toBe("method_not_allowed");
  });

  it("is refused while a claim holds the item", () => {
    for (const claim of ["requested", "sent", "received"] as const) {
      expect(checkPickup(facts({ basketMethods: ["counter", "email"] }), claim, NOW)).toBe(
        "already_claimed",
      );
    }
  });
});

describe("checkClaim", () => {
  const both = facts({ basketMethods: ["counter", "post", "email"] });

  it("allows an allowed method on an open item", () => {
    expect(checkClaim(both, "post", null, NOW)).toBeNull();
    expect(checkClaim(both, "email", "cancelled", NOW)).toBeNull();
  });

  it("refuses a method the business did not allow", () => {
    expect(checkClaim(facts(), "email", null, NOW)).toBe("method_not_allowed");
    expect(checkClaim(facts({ basketMethods: ["email"] }), "post", null, NOW)).toBe(
      "method_not_allowed",
    );
  });

  it("refuses a second claim and a closed item", () => {
    expect(checkClaim(both, "post", "requested", NOW)).toBe("already_claimed");
    expect(checkClaim({ ...both, state: "used" }, "post", null, NOW)).toBe("holding_not_open");
  });

  it("a counter-only competition prize cannot be claimed by post", () => {
    const prize = facts({
      kind: "prize",
      externalRef: "competition-prize:c",
      campaignId: null,
      lineNo: null,
      competitionMethods: ["counter"],
    });
    expect(checkClaim(prize, "post", null, NOW)).toBe("method_not_allowed");
  });
});

describe("claim states", () => {
  it("only a cancelled claim lets go of the item", () => {
    expect(isLiveClaim(null)).toBe(false);
    expect(isLiveClaim("cancelled")).toBe(false);
    expect(isLiveClaim("requested")).toBe(true);
    expect(isLiveClaim("received")).toBe(true);
  });

  it("the member can confirm only a claim that was sent", () => {
    expect(checkReceived("sent")).toBeNull();
    expect(checkReceived("requested")).toBe("claim_not_sent");
  });

  it("the business marks sent from requested; a repeat is a replay; the rest refuse", () => {
    expect(sentTransition("requested")).toBe("mark");
    expect(sentTransition("sent")).toBe("replay");
    expect(sentTransition("received")).toBe("refuse");
    expect(sentTransition("cancelled")).toBe("refuse");
  });
});

describe("use outcomes", () => {
  it("a freebie or gift is used; a prize is received, with the vault's reference", () => {
    expect(useOutcome("freebie", "h1")).toEqual({
      event: "used",
      eventRef: "used:h1",
      prizeStep: null,
    });
    expect(useOutcome("instant_gift", "h2").eventRef).toBe("used:h2");
    expect(useOutcome("prize", "h3")).toEqual({
      event: "claimed",
      eventRef: "prize-received:h3",
      prizeStep: "received",
    });
    expect(prizeWithBusinessRef("h3")).toBe("prize-with_business:h3");
  });
});
