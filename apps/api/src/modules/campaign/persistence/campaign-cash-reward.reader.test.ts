import { describe, expect, it, vi } from "vitest";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import {
  DrizzleCampaignCashRewardReader,
  attachRewardCash,
  type CampaignCashRewardReader,
} from "./campaign-cash-reward.reader";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

function dbWith(rows: unknown[]): { db: AppDb; execute: ReturnType<typeof vi.fn> } {
  const execute = vi.fn().mockResolvedValue({ rows });
  return { db: { execute } as unknown as AppDb, execute };
}

const pool = (overrides: Record<string, unknown> = {}) => ({
  campaign_id: A,
  region: "AU",
  cash_currency: "AUD",
  cash_deposit_minor: "10000",
  cash_per_viewer_minor: "250",
  cash_paid_minor: "0",
  cash_refunded_minor: "0",
  funded: true,
  ...overrides,
});

describe("DrizzleCampaignCashRewardReader", () => {
  it("names the amount per viewer for a funded pool, in its own currency", async () => {
    const { db } = dbWith([pool()]);
    const found = await new DrizzleCampaignCashRewardReader(db, true).cashRewardsFor([A, B]);
    expect(found.get(A)).toEqual({ amountMinor: 250, currency: "AUD" });
    expect(found.has(B)).toBe(false);
  });

  it("leaves out an unfunded pool, a spent pool and a currency that is not the region's", async () => {
    const { db } = dbWith([
      pool({ funded: false }),
      pool({ campaign_id: B, cash_paid_minor: "9900" }),
      pool({ campaign_id: "c", cash_currency: "IDR" }),
    ]);
    const found = await new DrizzleCampaignCashRewardReader(db, true).cashRewardsFor([A, B, "c"]);
    expect(found.size).toBe(0);
  });

  it("asks nothing and promises nothing while the cash simulation is off", async () => {
    const { db, execute } = dbWith([pool()]);
    const found = await new DrizzleCampaignCashRewardReader(db, false).cashRewardsFor([A]);
    expect(found.size).toBe(0);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe("attachRewardCash", () => {
  const items = [{ id: A }, { id: B }];
  const reader: CampaignCashRewardReader = {
    cashRewardsFor: () => Promise.resolve(new Map([[A, { amountMinor: 250, currency: "AUD" }]])),
  } as never;

  it("adds the cash to the items that have it and leaves the rest as they were", async () => {
    expect(await attachRewardCash(items, (i) => i.id, reader)).toEqual([
      { id: A, rewardCash: { amountMinor: 250, currency: "AUD" } },
      { id: B },
    ]);
  });

  it("returns the items untouched with no reader, or when the read fails", async () => {
    expect(await attachRewardCash(items, (i) => i.id, undefined)).toBe(items);
    const failing: CampaignCashRewardReader = {
      cashRewardsFor: () => Promise.reject(new Error("db down")),
    };
    expect(await attachRewardCash(items, (i) => i.id, failing)).toBe(items);
  });
});
