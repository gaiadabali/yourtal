import type { Currency } from "@yourtal/contracts/money/currency";
import { minorUnitExponent } from "@yourtal/contracts/money/minor-unit";
import type { HandoverMethod } from "@yourtal/contracts/reward/handover-method";
import {
  HANDOVER_LINE_KINDS,
  MAX_BASKET_LINES,
  setRewardBasketSchema,
  type RewardBasket,
  type SetRewardBasket,
} from "@yourtal/contracts/reward/reward-basket";
import type { BasketLineKind } from "@yourtal/contracts/reward/reward-instrument";

/** One basket line as the form holds it: numbers stay text until save. */
export interface BasketLineDraft {
  lineNo: number;
  kind: BasketLineKind;
  title: string;
  unitsPerViewer: string;
  thresholdCorrect: string;
  maxUnits: string;
  listingId: string;
  /** The competition a competition-entry line enters; blank until one is picked. */
  competitionId: string;
  validDays: string;
  /** How members receive it; the counter unless the business ticks more. */
  handoverMethods: HandoverMethod[];
  /** A points line only: the label shown next to the balance. Blank is none. */
  pointsLabel: string;
  /** Read-only, from the server. */
  issuedUnits: number;
}

export interface BasketCashDraft {
  on: boolean;
  /** Major units as typed, e.g. "250.00" AUD or "500000" IDR. */
  deposit: string;
  perViewer: string;
  thresholdCorrect: string;
}

export type BasketFormProblem = { at: "cash" } | { at: "line"; lineNo: number };

const optional = (n: number | null) => (n === null ? "" : String(n));

/** Major-unit text to integer minor units; NaN when it is not a number. */
export function toMinor(major: string, currency: Currency): number {
  const trimmed = major.trim();
  if (trimmed === "") return NaN;
  const value = Number(trimmed);
  return Number.isFinite(value) ? Math.round(value * 10 ** minorUnitExponent(currency)) : NaN;
}

export function toMajor(minor: number, currency: Currency): string {
  const exponent = minorUnitExponent(currency);
  return (minor / 10 ** exponent).toFixed(exponent);
}

export function emptyLine(lineNo: number): BasketLineDraft {
  return {
    lineNo,
    kind: "freebie",
    title: "",
    unitsPerViewer: "1",
    thresholdCorrect: "",
    maxUnits: "",
    listingId: "",
    competitionId: "",
    validDays: "",
    handoverMethods: ["counter"],
    pointsLabel: "",
    issuedUnits: 0,
  };
}

/** The next free line number, or null at the cap. */
export function nextLineNo(lines: readonly BasketLineDraft[]): number | null {
  if (lines.length >= MAX_BASKET_LINES) return null;
  return lines.reduce((max, line) => Math.max(max, line.lineNo), 0) + 1;
}

export function basketToDrafts(basket: RewardBasket): {
  cash: BasketCashDraft;
  lines: BasketLineDraft[];
} {
  const { cash } = basket;
  return {
    cash: cash
      ? {
          on: true,
          deposit: toMajor(cash.depositMinor, cash.currency),
          perViewer: toMajor(cash.perViewerMinor, cash.currency),
          thresholdCorrect: optional(cash.thresholdCorrect),
        }
      : { on: false, deposit: "", perViewer: "", thresholdCorrect: "" },
    lines: basket.lines.map((line) => ({
      lineNo: line.lineNo,
      kind: line.kind,
      title: line.title,
      unitsPerViewer: String(line.unitsPerViewer),
      thresholdCorrect: optional(line.thresholdCorrect),
      maxUnits: optional(line.maxUnits),
      listingId: line.listingId ?? "",
      competitionId: line.competitionId ?? "",
      validDays: optional(line.validDays),
      handoverMethods: [...line.handoverMethods],
      pointsLabel: line.pointsLabel ?? "",
      issuedUnits: line.issuedUnits,
    })),
  };
}

/** Blank is null; anything else must be a whole number (else NaN, which the schema refuses). */
function nullableInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isInteger(value) ? value : NaN;
}

/** The PUT body, or the first part of the form the contract refuses. */
export function draftsToRequest(
  cash: BasketCashDraft,
  lines: readonly BasketLineDraft[],
  currency: Currency,
): { ok: true; body: SetRewardBasket } | { ok: false; problem: BasketFormProblem } {
  const candidate = {
    cash: cash.on
      ? {
          currency,
          depositMinor: toMinor(cash.deposit, currency),
          perViewerMinor: toMinor(cash.perViewer, currency),
          thresholdCorrect: nullableInt(cash.thresholdCorrect),
        }
      : null,
    lines: lines.map((line) => ({
      lineNo: line.lineNo,
      kind: line.kind,
      title: line.title,
      // One entry per member, whatever was typed before the kind changed.
      unitsPerViewer:
        line.kind === "competition_entry" ? 1 : (nullableInt(line.unitsPerViewer) ?? NaN),
      thresholdCorrect: nullableInt(line.thresholdCorrect),
      maxUnits: nullableInt(line.maxUnits),
      listingId: line.kind === "voucher" ? line.listingId.trim() || null : null,
      competitionId: line.kind === "competition_entry" ? line.competitionId.trim() || null : null,
      validDays: nullableInt(line.validDays),
      // Only these kinds can be posted or emailed; a kind change drops the rest back to the counter.
      handoverMethods: HANDOVER_LINE_KINDS.includes(line.kind) ? line.handoverMethods : ["counter"],
      pointsLabel: line.kind === "business_points" ? line.pointsLabel.trim() || null : null,
    })),
  };
  const parsed = setRewardBasketSchema.safeParse(candidate);
  if (parsed.success) return { ok: true, body: parsed.data };
  const path = parsed.error.issues[0]?.path ?? [];
  if (path[0] === "lines" && typeof path[1] === "number") {
    return { ok: false, problem: { at: "line", lineNo: lines[path[1]]?.lineNo ?? 0 } };
  }
  if (path[0] === "cash") return { ok: false, problem: { at: "cash" } };
  // A duplicate line number: only possible if the form itself is wrong.
  return { ok: false, problem: { at: "line", lineNo: 0 } };
}
