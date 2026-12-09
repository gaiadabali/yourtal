import { describe, expect, it } from "vitest";
import {
  basketCurrencyFor,
  cashRefundableMinor,
  cashViewersLeft,
  rewardBasketSchema,
  setRewardBasketSchema,
} from "./reward-basket";
import {
  BASKET_LINE_KINDS,
  HOLDING_KINDS,
  REWARD_INSTRUMENTS,
  REWARD_KINDS,
  rewardInstrumentSchema,
} from "./reward-instrument";

const COMPETITION = "00000000-0000-4000-8000-0000000000c1";

const freebie = {
  lineNo: 1,
  kind: "freebie",
  title: "Free coffee",
  unitsPerViewer: 1,
  thresholdCorrect: 4,
  maxUnits: 200,
  listingId: null,
  validDays: 30,
};

describe("reward taxonomy", () => {
  it("describes every kind, and each description parses", () => {
    expect(Object.keys(REWARD_INSTRUMENTS).sort()).toEqual([...REWARD_KINDS].sort());
    for (const kind of REWARD_KINDS) {
      expect(rewardInstrumentSchema.parse(REWARD_INSTRUMENTS[kind]).kind).toBe(kind);
    }
  });

  it("keeps points and cash out of basket lines, and vouchers out of holdings", () => {
    expect(BASKET_LINE_KINDS).not.toContain("points");
    expect(BASKET_LINE_KINDS).not.toContain("cash");
    expect(HOLDING_KINDS).not.toContain("voucher");
  });

  it("redeems cash at a partner outlet's counter, from the simulated book", () => {
    expect(REWARD_INSTRUMENTS.cash.redeemPath).toBe("counter_code");
    expect(REWARD_INSTRUMENTS.cash.store).toBe("cash_sim");
  });
});

describe("setRewardBasketSchema", () => {
  it("accepts a cash pool and non-cash lines", () => {
    const parsed = setRewardBasketSchema.parse({
      cash: { currency: "AUD", depositMinor: 50_000, perViewerMinor: 200, thresholdCorrect: null },
      lines: [
        freebie,
        {
          ...freebie,
          lineNo: 2,
          kind: "competition_entry",
          title: "Entry",
          maxUnits: null,
          competitionId: COMPETITION,
        },
      ],
    });
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0]?.competitionId).toBeNull();
  });

  it("makes a competition-entry line name its competition, and only that kind does", () => {
    const entry = { ...freebie, kind: "competition_entry", title: "Entry" };
    const parse = (line: object) =>
      setRewardBasketSchema.safeParse({ cash: null, lines: [line] }).success;
    expect(parse(entry)).toBe(false);
    expect(parse({ ...entry, competitionId: null })).toBe(false);
    expect(parse({ ...entry, competitionId: "not-a-uuid" })).toBe(false);
    expect(parse({ ...entry, competitionId: COMPETITION })).toBe(true);
    expect(parse({ ...freebie, competitionId: COMPETITION })).toBe(false);
  });

  it("gives one entry per member on a competition-entry line", () => {
    const entry = {
      ...freebie,
      kind: "competition_entry",
      title: "Entry",
      competitionId: COMPETITION,
    };
    expect(
      setRewardBasketSchema.safeParse({ cash: null, lines: [{ ...entry, unitsPerViewer: 2 }] })
        .success,
    ).toBe(false);
    expect(
      setRewardBasketSchema.safeParse({ cash: null, lines: [{ ...entry, unitsPerViewer: 1 }] })
        .success,
    ).toBe(true);
  });

  it("accepts a basket with no cash at all", () => {
    expect(setRewardBasketSchema.safeParse({ cash: null, lines: [freebie] }).success).toBe(true);
  });

  it("refuses a per-viewer amount above the deposit, or zero", () => {
    const cash = {
      currency: "AUD",
      depositMinor: 100,
      perViewerMinor: 200,
      thresholdCorrect: null,
    };
    expect(setRewardBasketSchema.safeParse({ cash, lines: [] }).success).toBe(false);
    expect(
      setRewardBasketSchema.safeParse({ cash: { ...cash, perViewerMinor: 0 }, lines: [] }).success,
    ).toBe(false);
  });

  it("refuses fractional or negative money", () => {
    const cash = {
      currency: "AUD",
      depositMinor: 100.5,
      perViewerMinor: 10,
      thresholdCorrect: null,
    };
    expect(setRewardBasketSchema.safeParse({ cash, lines: [] }).success).toBe(false);
    expect(
      setRewardBasketSchema.safeParse({ cash: { ...cash, depositMinor: -1 }, lines: [] }).success,
    ).toBe(false);
  });

  it("ties listings to voucher lines only", () => {
    const voucherNoListing = { ...freebie, kind: "voucher" };
    expect(setRewardBasketSchema.safeParse({ cash: null, lines: [voucherNoListing] }).success).toBe(
      false,
    );
    const freebieWithListing = { ...freebie, listingId: "00000000-0000-4000-8000-000000000010" };
    expect(
      setRewardBasketSchema.safeParse({ cash: null, lines: [freebieWithListing] }).success,
    ).toBe(false);
    const voucher = { ...voucherNoListing, listingId: "00000000-0000-4000-8000-000000000010" };
    expect(setRewardBasketSchema.safeParse({ cash: null, lines: [voucher] }).success).toBe(true);
  });

  it("refuses points or cash as a line, a repeated line number, and more than ten lines", () => {
    expect(
      setRewardBasketSchema.safeParse({ cash: null, lines: [{ ...freebie, kind: "points" }] })
        .success,
    ).toBe(false);
    expect(setRewardBasketSchema.safeParse({ cash: null, lines: [freebie, freebie] }).success).toBe(
      false,
    );
    const eleven = Array.from({ length: 11 }, (_, i) => ({ ...freebie, lineNo: i + 1 }));
    expect(setRewardBasketSchema.safeParse({ cash: null, lines: eleven }).success).toBe(false);
  });
});

describe("handover methods and points label", () => {
  const parseLine = (line: object) =>
    setRewardBasketSchema.safeParse({ cash: null, lines: [line] });

  it("reads an old payload with neither field as counter and no label", () => {
    const parsed = setRewardBasketSchema.parse({ cash: null, lines: [freebie] });
    expect(parsed.lines[0]?.handoverMethods).toEqual(["counter"]);
    expect(parsed.lines[0]?.pointsLabel).toBeNull();
  });

  it("lets a freebie, gift or prize be posted or emailed", () => {
    for (const kind of ["freebie", "instant_gift", "prize"]) {
      const parsed = parseLine({ ...freebie, kind, handoverMethods: ["counter", "post", "email"] });
      expect(parsed.success).toBe(true);
    }
  });

  it("keeps points, voucher and entry lines at the counter", () => {
    const voucher = {
      ...freebie,
      kind: "voucher",
      listingId: "00000000-0000-4000-8000-000000000010",
    };
    const entry = {
      ...freebie,
      kind: "competition_entry",
      competitionId: COMPETITION,
      maxUnits: null,
    };
    const points = { ...freebie, kind: "business_points" };
    for (const line of [voucher, entry, points]) {
      expect(parseLine({ ...line, handoverMethods: ["post"] }).success).toBe(false);
      expect(parseLine({ ...line, handoverMethods: ["counter", "email"] }).success).toBe(false);
      expect(parseLine({ ...line, handoverMethods: ["counter"] }).success).toBe(true);
    }
  });

  it("refuses an empty, repeated or unknown list", () => {
    expect(parseLine({ ...freebie, handoverMethods: [] }).success).toBe(false);
    expect(parseLine({ ...freebie, handoverMethods: ["post", "post"] }).success).toBe(false);
    expect(parseLine({ ...freebie, handoverMethods: ["courier"] }).success).toBe(false);
  });

  it("allows a points label of 1 to 24 characters on a points line only", () => {
    const points = { ...freebie, kind: "business_points" };
    expect(parseLine({ ...points, pointsLabel: "stamps" }).success).toBe(true);
    expect(parseLine({ ...points, pointsLabel: "" }).success).toBe(false);
    expect(parseLine({ ...points, pointsLabel: "x".repeat(25) }).success).toBe(false);
    expect(parseLine({ ...freebie, pointsLabel: "stamps" }).success).toBe(false);
  });
});

describe("cash pool arithmetic", () => {
  const pool = { depositMinor: 1_000, paidMinor: 600, refundedMinor: 0, perViewerMinor: 150 };

  it("refunds what was not paid out", () => {
    expect(cashRefundableMinor(pool)).toBe(400);
    expect(cashRefundableMinor({ ...pool, refundedMinor: 400 })).toBe(0);
  });

  it("counts only viewers it can pay in full", () => {
    expect(cashViewersLeft(pool)).toBe(2);
    expect(cashViewersLeft({ ...pool, perViewerMinor: 0 })).toBe(0);
  });

  it("keeps each region in its own currency", () => {
    expect(basketCurrencyFor("AU")).toBe("AUD");
    expect(basketCurrencyFor("ID")).toBe("IDR");
  });

  it("marks every cash view as simulated", () => {
    const view = {
      campaignId: "00000000-0000-4000-8000-000000000001",
      region: "AU",
      cashAvailable: true,
      handoversAvailable: false,
      cash: {
        currency: "AUD",
        depositMinor: 1_000,
        perViewerMinor: 100,
        thresholdCorrect: null,
        paidMinor: 0,
        refundedMinor: 0,
        refundableMinor: 1_000,
        simulated: false,
      },
      lines: [],
    };
    expect(rewardBasketSchema.safeParse(view).success).toBe(false);
    expect(
      rewardBasketSchema.safeParse({ ...view, cash: { ...view.cash, simulated: true } }).success,
    ).toBe(true);
  });
});
