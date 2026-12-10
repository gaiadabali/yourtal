import { describe, expect, it } from "vitest";
import type { RewardBasket } from "@yourtal/contracts/reward/reward-basket";
import {
  basketToDrafts,
  draftsToRequest,
  emptyLine,
  nextLineNo,
  toMajor,
  toMinor,
  type BasketCashDraft,
} from "./campaign-basket-form";

const OFF: BasketCashDraft = { on: false, deposit: "", perViewer: "", thresholdCorrect: "" };

describe("money fields", () => {
  it("converts major units to integer minor units per currency", () => {
    expect(toMinor("250.50", "AUD")).toBe(25_050);
    expect(toMinor("500000", "IDR")).toBe(500_000);
    expect(toMinor("", "AUD")).toBeNaN();
    expect(toMinor("abc", "AUD")).toBeNaN();
    expect(toMajor(25_050, "AUD")).toBe("250.50");
    expect(toMajor(500_000, "IDR")).toBe("500000");
  });
});

describe("draftsToRequest", () => {
  it("builds a cash pool and lines the contract accepts", () => {
    const line = { ...emptyLine(1), title: "Free coffee", maxUnits: "100", validDays: "30" };
    const result = draftsToRequest(
      { on: true, deposit: "100", perViewer: "2.50", thresholdCorrect: "3" },
      [line],
      "AUD",
    );
    expect(result).toEqual({
      ok: true,
      body: {
        cash: { currency: "AUD", depositMinor: 10_000, perViewerMinor: 250, thresholdCorrect: 3 },
        lines: [
          {
            lineNo: 1,
            kind: "freebie",
            title: "Free coffee",
            unitsPerViewer: 1,
            thresholdCorrect: null,
            maxUnits: 100,
            listingId: null,
            competitionId: null,
            validDays: 30,
            handoverMethods: ["counter"],
            pointsLabel: null,
          },
        ],
      },
    });
  });

  it("sends a competition-entry line with its competition and one entry per member", () => {
    const COMPETITION = "00000000-0000-4000-8000-0000000000c1";
    const line = {
      ...emptyLine(1),
      kind: "competition_entry" as const,
      title: "Weekend draw",
      unitsPerViewer: "5",
      competitionId: COMPETITION,
    };
    const result = draftsToRequest(OFF, [line], "AUD");
    expect(result.ok && result.body.lines[0]).toMatchObject({
      kind: "competition_entry",
      competitionId: COMPETITION,
      unitsPerViewer: 1,
    });
  });

  it("points at a competition-entry line that has no competition yet", () => {
    const line = { ...emptyLine(3), kind: "competition_entry" as const, title: "Weekend draw" };
    expect(draftsToRequest(OFF, [line], "AUD")).toEqual({
      ok: false,
      problem: { at: "line", lineNo: 3 },
    });
  });

  it("drops a competition picked on a line that is not a competition entry", () => {
    const line = { ...emptyLine(1), title: "Prize", kind: "prize" as const, competitionId: "x" };
    const result = draftsToRequest(OFF, [line], "AUD");
    expect(result.ok && result.body.lines[0]?.competitionId).toBeNull();
  });

  it("points at the cash pool when per viewer exceeds the deposit", () => {
    const result = draftsToRequest(
      { on: true, deposit: "1", perViewer: "2", thresholdCorrect: "" },
      [],
      "AUD",
    );
    expect(result).toEqual({ ok: false, problem: { at: "cash" } });
  });

  it("points at the line that is wrong: a voucher with no listing, or no name", () => {
    const voucher = { ...emptyLine(4), kind: "voucher" as const, title: "Coffee voucher" };
    expect(draftsToRequest(OFF, [voucher], "AUD")).toEqual({
      ok: false,
      problem: { at: "line", lineNo: 4 },
    });
    expect(draftsToRequest(OFF, [emptyLine(2)], "AUD")).toEqual({
      ok: false,
      problem: { at: "line", lineNo: 2 },
    });
  });

  it("drops a listing id typed on a line that is not a voucher", () => {
    const line = { ...emptyLine(1), title: "Prize", kind: "prize" as const, listingId: "x" };
    const result = draftsToRequest(OFF, [line], "AUD");
    expect(result.ok && result.body.lines[0]?.listingId).toBeNull();
  });

  it("sends no cash when the pool is off", () => {
    const result = draftsToRequest(OFF, [], "IDR");
    expect(result).toEqual({ ok: true, body: { cash: null, lines: [] } });
  });
});

describe("lines", () => {
  it("numbers the next line after the highest, and stops at the cap", () => {
    expect(nextLineNo([])).toBe(1);
    expect(nextLineNo([emptyLine(1), emptyLine(5)])).toBe(6);
    expect(nextLineNo(Array.from({ length: 10 }, (_, i) => emptyLine(i + 1)))).toBeNull();
  });

  it("reads a stored basket back into the form", () => {
    const basket: RewardBasket = {
      campaignId: "00000000-0000-4000-8000-000000000001",
      region: "AU",
      cashAvailable: true,
      cash: {
        currency: "AUD",
        depositMinor: 10_000,
        perViewerMinor: 250,
        thresholdCorrect: null,
        paidMinor: 500,
        refundedMinor: 0,
        refundableMinor: 9_500,
        simulated: true,
      },
      lines: [
        {
          lineNo: 2,
          kind: "prize",
          title: "Weekend away",
          unitsPerViewer: 1,
          thresholdCorrect: 5,
          maxUnits: 1,
          listingId: null,
          competitionId: null,
          validDays: null,
          handoverMethods: ["post", "email"],
          pointsLabel: null,
          issuedUnits: 0,
        },
      ],
    } as RewardBasket;
    const drafts = basketToDrafts(basket);
    expect(drafts.cash).toEqual({
      on: true,
      deposit: "100.00",
      perViewer: "2.50",
      thresholdCorrect: "",
    });
    expect(drafts.lines[0]).toMatchObject({
      lineNo: 2,
      thresholdCorrect: "5",
      validDays: "",
      handoverMethods: ["post", "email"],
    });
  });
});

describe("handover methods and points label", () => {
  const send = (line: ReturnType<typeof emptyLine>) => draftsToRequest(OFF, [line], "AUD");

  it("sends the ticked methods on a freebie, and refuses a line with none", () => {
    const line = { ...emptyLine(1), title: "Free coffee" };
    const ok = send({ ...line, handoverMethods: ["post", "email"] });
    expect(ok.ok && ok.body.lines[0]?.handoverMethods).toEqual(["post", "email"]);
    expect(send({ ...line, handoverMethods: [] })).toEqual({
      ok: false,
      problem: { at: "line", lineNo: 1 },
    });
  });

  it("drops back to the counter when the kind cannot be posted", () => {
    const line = { ...emptyLine(1), title: "Club", kind: "business_points" as const };
    const result = send({ ...line, handoverMethods: ["post"], pointsLabel: " stamps " });
    expect(result.ok && result.body.lines[0]).toMatchObject({
      handoverMethods: ["counter"],
      pointsLabel: "stamps",
    });
  });

  it("sends no points label on other kinds, and none for a blank one", () => {
    const freebie = { ...emptyLine(1), title: "Mug", pointsLabel: "stamps" };
    expect(send(freebie).ok && send(freebie)).toMatchObject({
      body: { lines: [{ pointsLabel: null }] },
    });
    const blank = { ...emptyLine(1), title: "Club", kind: "business_points" as const };
    expect(send(blank)).toMatchObject({ body: { lines: [{ pointsLabel: null }] } });
  });
});
