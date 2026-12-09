import { describe, expect, it } from "vitest";
import { JURISDICTION_POLICIES } from "@yourtal/jurisdiction/policy-data";
import { loadAppConfig } from "../../config/app-config";
import { competitionModeFor, mayDraw } from "./competition/competition-gate";
import { looseTsQuery, queryWords, relevanceOf } from "./library/library-search";
import { awardCode } from "./tender/tender.service";

const base = {
  DATABASE_URL: "postgres://yourtal_app:app_local_only@127.0.0.1:26432/yourtal",
  CHECKPOINT_TOKEN_SECRET: "test-only-checkpoint-signing-key-not-a-real-secret",
  WEBHOOK_SECRET_ENCRYPTION_KEY: "test-only-webhook-secret-encryption-key-not-a-real-secret",
  SNAP_APP_PARTNER_SECRET: "test-only-snap-app-partner-secret-not-a-real-secret",
  HLS_SIGNING_SECRET: "test-only-hls-signing-secret-not-a-real-one",
  TOTP_SECRET_ENCRYPTION_KEY: "test-only-totp-secret-encryption-key-not-a-real-one",
};

describe("competitions stay off in production until an admin records a permit", () => {
  it("keeps prizeDrawsEnabled false in AU and ID (no standing permit)", () => {
    expect(JURISDICTION_POLICIES.AU.prizeDrawsEnabled).toBe(false);
    expect(JURISDICTION_POLICIES.ID.prizeDrawsEnabled).toBe(false);
  });

  it("refuses to boot the staging simulation in production, and leaves it off by default", () => {
    expect(() =>
      loadAppConfig({ ...base, APP_ENV: "production", COMPETITIONS_STAGING_MODE: "true" }),
    ).toThrow(/COMPETITIONS_STAGING_MODE/);
    expect(loadAppConfig({ ...base, APP_ENV: "production" }).competitionsStaging).toEqual({
      enabled: false,
    });
    expect(
      loadAppConfig({ ...base, APP_ENV: "staging", COMPETITIONS_STAGING_MODE: "true" })
        .competitionsStaging,
    ).toEqual({ enabled: true });
  });

  it("production (no staging mode): no competition without the business's permit", () => {
    const production = { stagingEnabled: false } as const;
    expect(
      competitionModeFor({ region: "AU", jurisdiction: "NSW", permitted: [], ...production }),
    ).toBeNull();
    expect(
      competitionModeFor({ region: "ID", jurisdiction: "ID", permitted: [], ...production }),
    ).toBeNull();
    expect(
      competitionModeFor({ region: "AU", jurisdiction: "NSW", permitted: ["VIC"], ...production }),
    ).toBeNull();
    expect(
      competitionModeFor({ region: "AU", jurisdiction: "NSW", permitted: ["NSW"], ...production }),
    ).toBe("permitted");
  });

  it("staging runs an unpermitted one as a named simulation, never across regions", () => {
    expect(
      competitionModeFor({
        region: "AU",
        jurisdiction: "QLD",
        permitted: [],
        stagingEnabled: true,
      }),
    ).toBe("staging_simulation");
    expect(
      competitionModeFor({ region: "AU", jurisdiction: "ID", permitted: [], stagingEnabled: true }),
    ).toBeNull();
  });

  it("a staging competition cannot be drawn once the simulation is off, nor a revoked permit's", () => {
    const row = { region: "AU", jurisdiction: "NSW" } as const;
    expect(
      mayDraw({ ...row, mode: "staging_simulation", permitted: [], stagingEnabled: false }),
    ).toBe(false);
    expect(mayDraw({ ...row, mode: "permitted", permitted: [], stagingEnabled: true })).toBe(false);
    expect(mayDraw({ ...row, mode: "permitted", permitted: ["NSW"], stagingEnabled: false })).toBe(
      true,
    );
  });
});

describe("the library's query handling", () => {
  it("keeps letters and digits only, so the built tsquery can carry nothing else", () => {
    expect(queryWords("Running shoes!! & | ':* size 42")).toEqual([
      "running",
      "shoes",
      "size",
      "42",
    ]);
    expect(looseTsQuery(queryWords("sepatu lari"))).toBe("sepatu:* | lari:*");
    expect(queryWords("a & |")).toEqual([]);
  });

  it("ranks every-word matches above near spellings, and says which matched", () => {
    const every = relevanceOf({ allWords: true, fts: 0.1, trgm: 0.9, categorySim: 0 });
    const typo = relevanceOf({ allWords: false, fts: 0, trgm: 0.6, categorySim: 0 });
    const category = relevanceOf({ allWords: false, fts: 0, trgm: 0.2, categorySim: 0.7 });
    expect(every.relevance).toBeGreaterThan(typo.relevance);
    expect(every.matchedBy).toBe("words");
    expect(typo.matchedBy).toBe("spelling");
    expect(category.matchedBy).toBe("category");
    expect(every.relevance).toBeLessThanOrEqual(1);
  });
});

describe("tender voucher codes", () => {
  it("are two blocks of four, with no 0/O or 1/I", () => {
    for (let i = 0; i < 50; i += 1)
      expect(awardCode()).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  });
});

describe("GOD's draw switch (WP5-T3)", () => {
  const house = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";

  it("is off by default and needs the house business to switch on", () => {
    expect(loadAppConfig({ ...base, APP_ENV: "staging" }).godDraw).toEqual({
      enabled: false,
      businessId: null,
    });
    expect(() => loadAppConfig({ ...base, APP_ENV: "staging", GOD_DRAW: "true" })).toThrow(
      /GOD_DRAW_BUSINESS_ID/,
    );
    expect(
      loadAppConfig({ ...base, APP_ENV: "staging", GOD_DRAW: "true", GOD_DRAW_BUSINESS_ID: house })
        .godDraw,
    ).toEqual({ enabled: true, businessId: house });
  });

  it("is allowed in production, where the permit gate still refuses a draw without a permit", () => {
    const config = loadAppConfig({
      ...base,
      APP_ENV: "production",
      GOD_DRAW: "true",
      GOD_DRAW_BUSINESS_ID: house,
    });
    expect(config.godDraw?.enabled).toBe(true);
    expect(config.competitionsStaging).toEqual({ enabled: false });
    expect(
      competitionModeFor({
        region: "AU",
        jurisdiction: "NSW",
        permitted: [],
        stagingEnabled: false,
      }),
    ).toBeNull();
  });
});
