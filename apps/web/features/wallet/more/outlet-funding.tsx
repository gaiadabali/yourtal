import type { Currency } from "@yourtal/contracts/money/currency";
import { formatMinor } from "../wallet-money";

export interface OutletFundingLinesProps {
  currency: Currency;
  memberCashMinor: number;
  businessUpliftMinor: number;
  counterValueMinor: number;
  locale: string;
  labels: { yourCash: string; addedBy: string; counterValue: string };
}

/** The member's cash and the business's uplift, always two lines, then what the counter takes off the bill. */
export function OutletFundingLines({
  currency,
  memberCashMinor,
  businessUpliftMinor,
  counterValueMinor,
  locale,
  labels,
}: OutletFundingLinesProps) {
  const rows: readonly [string, number, boolean][] = [
    [labels.yourCash, memberCashMinor, false],
    [labels.addedBy, businessUpliftMinor, false],
    [labels.counterValue, counterValueMinor, true],
  ];
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-body-sm font-sans">
      {rows.map(([label, amount, total]) => (
        <div
          key={label}
          className={
            total
              ? "col-span-2 mt-1 grid grid-cols-subgrid border-t border-border-subtle pt-1"
              : "col-span-2 grid grid-cols-subgrid"
          }
        >
          <dt className={total ? "font-semibold text-fg" : "text-fg-muted"}>{label}</dt>
          <dd className={total ? "font-semibold text-fg" : "text-fg"}>
            {formatMinor(amount, currency, locale)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
