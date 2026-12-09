import * as React from "react";
import { cn } from "../cn";

export type Currency = "AUD" | "IDR";

/** Minor-unit exponent per currency (K6): AUD has cents, IDR has none. */
const EXPONENT: Record<Currency, number> = { AUD: 2, IDR: 0 };

/** The symbol cash is written with: Australian dollars as "AUD $" (never a bare "$"), rupiah as "Rp". */
const CASH_SYMBOL: Record<Currency, string> = { AUD: "AUD $", IDR: "Rp" };

/**
 * The string `MoneyAmount` renders, for prose that embeds an amount (the same locale, symbol and digits as everywhere else).
 * Australian dollars read "AUD $12.50", never a bare "$"; other currencies keep Intl's own symbol.
 */
export function formatMoneyAmount(
  amountMinor: number,
  currency: Currency,
  locale = "en-AU",
): string {
  const exponent = EXPONENT[currency];
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  })
    .formatToParts(amountMinor / 10 ** exponent)
    .map((part) => (part.type === "currency" && currency === "AUD" ? CASH_SYMBOL.AUD : part.value))
    .join("");
}

/**
 * Cash for member copy ("Earn AUD $12.50", "Dapat Rp25.000"). Same digits and grouping as
 * `formatMoneyAmount`, with rupiah also shortened to "Rp" (Intl writes "IDR" in en-AU).
 */
export function formatCashAmount(
  amountMinor: number,
  currency: Currency,
  locale = "en-AU",
): string {
  const exponent = EXPONENT[currency];
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  })
    .formatToParts(amountMinor / 10 ** exponent)
    .map((part) => (part.type === "currency" ? CASH_SYMBOL[currency] : part.value))
    .join("");
}

export interface MoneyAmountProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  /** Integer minor units (cents for AUD, whole rupiah for IDR). Never a float. */
  amountMinor: number;
  /** From the data the amount belongs to — never inferred from the viewer. */
  currency: Currency;
  /** Number formatting locale. Defaults to en-AU; pass the viewer's region locale. */
  locale?: string;
}

/**
 * Renders a money amount. The only arithmetic here is dividing by 10^exponent
 * to get the display value; every place value, symbol and grouping comes
 * from Intl.NumberFormat so it always matches the target locale's convention.
 */
export const MoneyAmount = React.forwardRef<HTMLSpanElement, MoneyAmountProps>(
  ({ amountMinor, currency, locale = "en-AU", className, ...props }, ref) => {
    const formatted = React.useMemo(
      () => formatMoneyAmount(amountMinor, currency, locale),
      [amountMinor, currency, locale],
    );

    return (
      <span ref={ref} className={cn("text-numeric", className)} {...props}>
        {formatted}
      </span>
    );
  },
);
MoneyAmount.displayName = "MoneyAmount";
