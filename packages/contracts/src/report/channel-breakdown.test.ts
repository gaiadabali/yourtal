import { describe, expect, it } from "vitest";
import { createCodeBatchSchema } from "../profile/profile-api";
import { campaignReportResultSchema } from "./campaign-report";

describe("batch medium (WP5-T5)", () => {
  const batch = { kind: "per_member", count: 1 } as const;

  it("accepts tv or radio on a broadcast response batch", () => {
    for (const medium of ["tv", "radio"]) {
      expect(
        createCodeBatchSchema.safeParse({ ...batch, channel: "broadcast_response", medium })
          .success,
      ).toBe(true);
    }
  });

  it("refuses a medium on any other channel, and a medium that is not tv or radio", () => {
    expect(
      createCodeBatchSchema.safeParse({ ...batch, channel: "print_code", medium: "tv" }).success,
    ).toBe(false);
    expect(
      createCodeBatchSchema.safeParse({ ...batch, channel: "broadcast_response", medium: "web" })
        .success,
    ).toBe(false);
  });

  it("leaves the medium optional", () => {
    expect(
      createCodeBatchSchema.safeParse({ ...batch, channel: "broadcast_response" }).success,
    ).toBe(true);
  });
});

describe("report channel breakdown (WP5-T5)", () => {
  const suppressed = {
    campaignId: "11111111-1111-4111-8111-111111111111",
    suppressed: true,
    floor: 10,
    openViews: null,
  };

  it("carries rows with a hidden (null) count, or none at all", () => {
    const rows = [
      { channel: "broadcast_response", medium: "tv", redemptions: 30 },
      { channel: "broadcast_response", medium: "radio", redemptions: null },
      { channel: "print_code", medium: null, redemptions: 12 },
    ];
    expect(
      campaignReportResultSchema.safeParse({ ...suppressed, channelBreakdown: rows }).success,
    ).toBe(true);
    expect(campaignReportResultSchema.safeParse(suppressed).success).toBe(true);
  });

  it("refuses an unknown channel or medium", () => {
    const bad = (row: object) =>
      campaignReportResultSchema.safeParse({ ...suppressed, channelBreakdown: [row] }).success;
    expect(bad({ channel: "carrier_pigeon", medium: null, redemptions: 1 })).toBe(false);
    expect(bad({ channel: "broadcast_response", medium: "web", redemptions: 1 })).toBe(false);
  });
});
