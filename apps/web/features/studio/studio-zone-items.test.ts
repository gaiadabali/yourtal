import { describe, expect, it } from "vitest";
import { getStudioTranslator } from "./studio-i18n";
import { buildStudioNavItems, isActiveZone } from "./studio-zone-items";

const t = getStudioTranslator("en-AU");
const tId = getStudioTranslator("id-ID");

describe("buildStudioNavItems", () => {
  it("builds one nav item per visible zone, in order, with the right route", () => {
    const items = buildStudioNavItems(["campaigns", "team"], t);
    expect(items.map(({ zone, href, label }) => ({ zone, href, label }))).toEqual([
      { zone: "campaigns", href: "/studio/campaigns", label: "Campaigns" },
      { zone: "team", href: "/studio/team", label: "Team" },
    ]);
  });

  it("names the zones in Indonesian for an id-ID viewer", () => {
    const items = buildStudioNavItems(["campaigns", "inventory", "team"], tId);
    expect(items.map((item) => item.label)).toEqual(["Kampanye", "Inventaris", "Tim"]);
    expect(items.every((item) => item.blurb.length > 0)).toBe(true);
  });

  it("lists Competitions and Tenders, named in both languages", () => {
    const items = buildStudioNavItems(["competitions", "tenders"], t);
    expect(items.map(({ href, label }) => ({ href, label }))).toEqual([
      { href: "/studio/competitions", label: "Competitions" },
      { href: "/studio/tenders", label: "Tenders" },
    ]);
    expect(buildStudioNavItems(["competitions", "tenders"], tId).map((i) => i.label)).toEqual([
      "Kompetisi",
      "Tender",
    ]);
  });

  it("lists Handovers after Competitions, named in both languages", () => {
    const items = buildStudioNavItems(["competitions", "handovers"], t);
    expect(items.map(({ href, label }) => ({ href, label }))).toEqual([
      { href: "/studio/competitions", label: "Competitions" },
      { href: "/studio/handovers", label: "Handovers" },
    ]);
    expect(buildStudioNavItems(["handovers"], tId).map((i) => i.label)).toEqual(["Penyerahan"]);
  });

  it("lists Outlets, named in both languages", () => {
    const items = buildStudioNavItems(["outlets"], t);
    expect(items.map(({ href, label }) => ({ href, label }))).toEqual([
      { href: "/studio/outlets", label: "Outlets" },
    ]);
    expect(buildStudioNavItems(["outlets"], tId).map((i) => i.label)).toEqual(["Outlet"]);
  });

  it("returns nothing for an empty zone list", () => {
    expect(buildStudioNavItems([], t)).toEqual([]);
  });
});

describe("isActiveZone", () => {
  it("matches only the exact path, never a prefix", () => {
    expect(isActiveZone("/studio/team", "/studio/team")).toBe(true);
    expect(isActiveZone("/studio", "/studio/team")).toBe(false);
    expect(isActiveZone("/studio/team/anything", "/studio/team")).toBe(false);
  });
});

describe("Invoices in the nav", () => {
  it("follows Billing, with its own route, and appears only when Billing does", () => {
    const items = buildStudioNavItems(["campaigns", "billing", "team"], t);
    expect(items.map(({ zone, href }) => ({ zone, href }))).toEqual([
      { zone: "campaigns", href: "/studio/campaigns" },
      { zone: "billing", href: "/studio/billing" },
      { zone: "invoices", href: "/studio/billing/invoices" },
      { zone: "team", href: "/studio/team" },
    ]);
    expect(items[2]?.label).toBe("Invoices");
    expect(
      buildStudioNavItems(["campaigns", "team"], t).some((item) => item.zone === "invoices"),
    ).toBe(false);
  });

  it("lights up only the page you are on", () => {
    expect(isActiveZone("/studio/billing/invoices", "/studio/billing/invoices")).toBe(true);
    expect(isActiveZone("/studio/billing/invoices", "/studio/billing")).toBe(false);
  });

  it("is named in Indonesian for an id-ID viewer", () => {
    const items = buildStudioNavItems(["billing"], tId);
    expect(items.map((item) => item.label)).toEqual(["Tagihan", "Faktur"]);
  });
});
