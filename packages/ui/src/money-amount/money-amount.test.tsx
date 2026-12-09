import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MoneyAmount, formatCashAmount, formatMoneyAmount } from "./money-amount";

describe("MoneyAmount", () => {
  it("renders AUD minor units as AUD $ with Intl's en-AU digits", () => {
    const { container } = render(<MoneyAmount amountMinor={450} currency="AUD" />);
    expect(container.textContent).toBe("AUD $4.50");
  });

  it("renders IDR with zero decimals against Intl's own id-ID output", () => {
    const { container } = render(<MoneyAmount amountMinor={25000} currency="IDR" locale="id-ID" />);
    const expected = new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(25000);
    expect(container.textContent).toBe(expected);
  });

  it("never does float arithmetic beyond the display divide", () => {
    // 12345 minor units (AUD) is exactly AUD $123.45 - no rounding drift.
    const { container } = render(<MoneyAmount amountMinor={12345} currency="AUD" />);
    expect(container.textContent).toContain("123.45");
  });
});

describe("formatMoneyAmount", () => {
  it("writes AUD as AUD $, never a bare $", () => {
    expect(formatMoneyAmount(1250, "AUD")).toBe("AUD $12.50");
    expect(formatMoneyAmount(1250, "AUD", "id-ID")).toBe("AUD $12,50");
  });
});

describe("formatCashAmount", () => {
  it("writes AUD as AUD $ with cents", () => {
    expect(formatCashAmount(1250, "AUD")).toBe("AUD $12.50");
    expect(formatCashAmount(5, "AUD")).toBe("AUD $0.05");
    expect(formatCashAmount(123456, "AUD", "en-AU")).toBe("AUD $1,234.56");
  });

  it("keeps AUD $ for an Indonesian-locale reader of an AUD amount", () => {
    expect(formatCashAmount(1250, "AUD", "id-ID")).toBe("AUD $12,50");
  });

  it("writes IDR as Rp with no decimals and the id-ID grouping", () => {
    expect(formatCashAmount(25000, "IDR", "id-ID")).toMatch(/^Rp\s?25\.000$/);
  });

  it("writes IDR as Rp in en-AU too", () => {
    expect(formatCashAmount(25000, "IDR")).toMatch(/^Rp\s?25,000$/);
  });
});
