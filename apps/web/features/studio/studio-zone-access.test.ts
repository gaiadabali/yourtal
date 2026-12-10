import { describe, expect, it } from "vitest";
import { canEditZone, canViewZone, getVisibleZones } from "./studio-zone-access";

const ALL_RELATIONSHIPS = ["advertiser", "supplier", "redeemer"] as const;

describe("studio-zone-access", () => {
  it("shows owner and admin every zone when the business holds all three relationships", () => {
    expect(getVisibleZones("owner", ALL_RELATIONSHIPS)).toEqual([
      "campaigns",
      "competitions",
      "handovers",
      "outlets",
      "inventory",
      "tenders",
      "reports",
      "billing",
      "team",
      "redemptions",
      "developers",
      "channel",
    ]);
    expect(getVisibleZones("admin", ALL_RELATIONSHIPS)).toEqual([
      "campaigns",
      "competitions",
      "handovers",
      "outlets",
      "inventory",
      "tenders",
      "reports",
      "billing",
      "team",
      "redemptions",
      "developers",
      "channel",
    ]);
  });

  it("hides a relationship-gated zone the business does not hold, matching docs/17 §2's 'shows only the ones they use'", () => {
    // advertiser + supplier, no redeemer — mirrors longNameBusinessFixture.
    const relationships = ["advertiser", "supplier"] as const;
    expect(getVisibleZones("owner", relationships)).toEqual([
      "campaigns",
      "competitions",
      "handovers",
      "outlets",
      "inventory",
      "tenders",
      "reports",
      "billing",
      "team",
      "redemptions",
      "developers",
      "channel",
    ]);
  });

  it("gates Redemptions and Developers the same as Team: owner and admin only", () => {
    for (const zone of ["redemptions", "developers"] as const) {
      expect(canViewZone(zone, "owner", ALL_RELATIONSHIPS)).toBe(true);
      expect(canViewZone(zone, "admin", ALL_RELATIONSHIPS)).toBe(true);
      for (const role of ["marketer", "merchandiser", "finance", "analyst"] as const) {
        expect(canViewZone(zone, role, ALL_RELATIONSHIPS)).toBe(false);
      }
    }
  });

  it("gates Outlets like Team: owner and admin, whatever relationships the business holds", () => {
    for (const role of ["owner", "admin"] as const) {
      expect(canViewZone("outlets", role, [])).toBe(true);
      expect(canEditZone("outlets", role, [])).toBe(true);
    }
    for (const role of ["marketer", "merchandiser", "finance", "analyst"] as const) {
      expect(canViewZone("outlets", role, ALL_RELATIONSHIPS)).toBe(false);
    }
  });

  it("redemptions has no edit action for anyone — view-only zone", () => {
    for (const role of ["owner", "admin"] as const) {
      expect(canEditZone("redemptions", role, ALL_RELATIONSHIPS)).toBe(false);
    }
  });

  it("mirrors team_test.yaml: only owner and admin may even view Team", () => {
    expect(canViewZone("team", "owner", ALL_RELATIONSHIPS)).toBe(true);
    expect(canViewZone("team", "admin", ALL_RELATIONSHIPS)).toBe(true);
    for (const role of ["marketer", "merchandiser", "finance", "analyst"] as const) {
      expect(canViewZone("team", role, ALL_RELATIONSHIPS)).toBe(false);
    }
  });

  it("gates Channel settings the same as Team: owner and admin only", () => {
    expect(canEditZone("channel", "owner", ALL_RELATIONSHIPS)).toBe(true);
    expect(canEditZone("channel", "admin", ALL_RELATIONSHIPS)).toBe(true);
    for (const role of ["marketer", "merchandiser", "finance", "analyst"] as const) {
      expect(canViewZone("channel", role, ALL_RELATIONSHIPS)).toBe(false);
    }
  });

  it("mirrors business_test.yaml: analyst views campaigns and inventory but edits neither", () => {
    expect(canViewZone("campaigns", "analyst", ALL_RELATIONSHIPS)).toBe(true);
    expect(canEditZone("campaigns", "analyst", ALL_RELATIONSHIPS)).toBe(false);
    expect(canViewZone("inventory", "analyst", ALL_RELATIONSHIPS)).toBe(true);
    expect(canEditZone("inventory", "analyst", ALL_RELATIONSHIPS)).toBe(false);
  });

  it("gates Competitions like Campaigns and Tenders like Inventory (the resources they run through)", () => {
    expect(canEditZone("competitions", "marketer", ALL_RELATIONSHIPS)).toBe(true);
    expect(canViewZone("competitions", "analyst", ALL_RELATIONSHIPS)).toBe(true);
    expect(canEditZone("competitions", "analyst", ALL_RELATIONSHIPS)).toBe(false);
    expect(canViewZone("competitions", "merchandiser", ALL_RELATIONSHIPS)).toBe(false);
    expect(canEditZone("tenders", "merchandiser", ALL_RELATIONSHIPS)).toBe(true);
    expect(canViewZone("tenders", "marketer", ALL_RELATIONSHIPS)).toBe(false);
    // Each follows the relationship its resource needs.
    expect(canViewZone("competitions", "owner", ["supplier"])).toBe(false);
    expect(canViewZone("tenders", "owner", ["advertiser"])).toBe(false);
  });

  it("gates Handovers like Campaigns: the advertiser relationship, marketers send, analysts only look", () => {
    expect(canEditZone("handovers", "marketer", ALL_RELATIONSHIPS)).toBe(true);
    expect(canViewZone("handovers", "analyst", ALL_RELATIONSHIPS)).toBe(true);
    expect(canEditZone("handovers", "analyst", ALL_RELATIONSHIPS)).toBe(false);
    expect(canViewZone("handovers", "merchandiser", ALL_RELATIONSHIPS)).toBe(false);
    expect(canViewZone("handovers", "owner", ["supplier"])).toBe(false);
  });

  it("gives marketer campaigns edit but no inventory access at all", () => {
    expect(canEditZone("campaigns", "marketer", ALL_RELATIONSHIPS)).toBe(true);
    expect(canViewZone("inventory", "marketer", ALL_RELATIONSHIPS)).toBe(false);
  });

  it("gives finance billing edit and report view, nothing else", () => {
    expect(canEditZone("billing", "finance", ALL_RELATIONSHIPS)).toBe(true);
    expect(canViewZone("reports", "finance", ALL_RELATIONSHIPS)).toBe(true);
    expect(canViewZone("campaigns", "finance", ALL_RELATIONSHIPS)).toBe(false);
    expect(canViewZone("team", "finance", ALL_RELATIONSHIPS)).toBe(false);
  });

  it("reports has no edit action for anyone — view-only zone", () => {
    for (const role of [
      "owner",
      "admin",
      "marketer",
      "merchandiser",
      "finance",
      "analyst",
    ] as const) {
      expect(canEditZone("reports", role, ALL_RELATIONSHIPS)).toBe(false);
    }
  });
});
