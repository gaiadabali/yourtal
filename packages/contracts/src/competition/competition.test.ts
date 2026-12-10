import { describe, expect, it } from "vitest";
import { createCompetitionSchema } from "./competition";

const base = {
  title: "Summer draw",
  prizeTitle: "Dinner for two",
  terms: "Open to adults in Australia. One entry per member. Draw at close.",
  opensAt: "2026-12-20T00:00:00.000Z",
  closesAt: "2027-01-20T00:00:00.000Z",
  jurisdiction: "NSW",
};

describe("createCompetitionSchema prizeHandoverMethods", () => {
  it("reads an old payload without the field as counter", () => {
    expect(createCompetitionSchema.parse(base).prizeHandoverMethods).toEqual(["counter"]);
  });

  it("accepts one to three different methods", () => {
    const parsed = createCompetitionSchema.parse({
      ...base,
      prizeHandoverMethods: ["post", "email"],
    });
    expect(parsed.prizeHandoverMethods).toEqual(["post", "email"]);
  });

  it("refuses an empty, repeated or unknown list", () => {
    for (const prizeHandoverMethods of [[], ["post", "post"], ["courier"]]) {
      expect(createCompetitionSchema.safeParse({ ...base, prizeHandoverMethods }).success).toBe(
        false,
      );
    }
  });
});
