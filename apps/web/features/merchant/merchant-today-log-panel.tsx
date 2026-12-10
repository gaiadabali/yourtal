import type { CounterLogEntry } from "@yourtal/contracts/device/counter-redemption";
import { formatMerchantMoney } from "./merchant-money";
import { Card, CardContent, CardHeader, CardTitle } from "@yourtal/ui/card";
import type { MerchantCopy } from "./merchant-i18n";
import type { MerchantLocale } from "./merchant-device";
import { formatMerchantTime } from "./merchant-time";
import type { Currency } from "@yourtal/contracts/money/currency";
import type { Region } from "@yourtal/contracts/region";
import type { OutletSpendLogEntry } from "./merchant-outlet-spend-state";

interface LogRow {
  key: string;
  title: string;
  /** Names a row that is not a voucher (a cash spend). */
  detail: string | null;
  amountMinor: number;
  currency: Currency;
  capturedAt: string;
}

export interface MerchantTodayLogPanelProps {
  entries: readonly CounterLogEntry[];
  /** Cash spends taken off a bill at this counter since it opened, listed with the vouchers. */
  spends?: readonly OutletSpendLogEntry[] | undefined;
  locale: MerchantLocale;
  /** The device region's own currency, for an empty log's total. */
  currency: Currency;
  /** The device's region, whose clock the times are shown on. */
  region: Region;
  copy: MerchantCopy;
}

/**
 * Today's redemptions with a running total, scoped to
 * `policies/resource_policies/redemption.yaml`'s `counter-device-sees-
 * today-only` rule. TASKS.md 8.2 REWRITE: `entries` is now the server's own
 * answer (`GET /api/counter/log`), so every one of them is a real,
 * confirmed capture — there is no "pending" or "failed" status left to
 * show (those never made it into the server's log at all).
 */
export function MerchantTodayLogPanel({
  entries,
  spends = [],
  locale,
  currency: deviceCurrency,
  region,
  copy,
}: MerchantTodayLogPanelProps) {
  const rows: LogRow[] = [
    ...entries.map((entry) => ({
      key: entry.captureId,
      title: entry.offerTitle ?? copy.todayUnnamedVoucher,
      detail: null,
      amountMinor: entry.amountMinor,
      currency: entry.currency,
      capturedAt: entry.capturedAt,
    })),
    ...spends.map((spend) => ({
      key: `spend-${spend.spendId}`,
      title: spend.outletName,
      detail: copy.todayCashSpend,
      amountMinor: spend.counterValueMinor,
      currency: spend.currency,
      capturedAt: spend.capturedAt,
    })),
  ].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  const currency = rows[0]?.currency ?? deviceCurrency;
  // A running total is one currency's; a device only ever sees its own region's.
  const total = rows.reduce(
    (sum, row) => (row.currency === currency ? sum + row.amountMinor : sum),
    0,
  );

  return (
    <Card>
      <CardHeader className="flex-row items-baseline justify-between">
        <CardTitle as="h2" className="text-base">
          {copy.todayHeading}
        </CardTitle>
        <p className="text-lg font-sans font-semibold tabular-nums text-fg">
          {formatMerchantMoney(total, currency, locale)}
        </p>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm font-sans text-fg-muted">{copy.todayEmpty}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map((row) => (
              <li
                key={row.key}
                className="flex items-center justify-between border-b border-border pb-2 text-sm last:border-b-0"
              >
                <div className="flex flex-col">
                  <span className="text-fg">{row.title}</span>
                  <span className="text-xs text-fg-muted">
                    {row.detail ? `${row.detail} · ` : ""}
                    {formatMerchantTime(row.capturedAt, locale, region)}
                  </span>
                </div>
                <span className="tabular-nums text-fg">
                  {formatMerchantMoney(row.amountMinor, row.currency, locale)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
