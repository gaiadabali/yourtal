import type { WalletActivity, WalletActivityItem } from "@yourtal/contracts/reward/wallet-activity";
import { formatMoney, asDisplayIdr } from "@yourtal/contracts/money/format";
import { formatShortDate, type SupportedLocale } from "./wallet-format";

export type HistoryT = (key: string, values?: Record<string, string | number>) => string;

/** The holdings that keep their history in `GET /api/wallet/activity` (points keep theirs below). */
export type HistoryKind =
  | "cash"
  | "voucher"
  | "business_points"
  | "freebie"
  | "prize"
  | "competition_entry"
  | "instant_gift";

export interface HoldingHistoryProps {
  kind: HistoryKind;
  /** Null when the read failed: nothing is drawn rather than a false "nothing yet". */
  activity: WalletActivity | null;
  t: HistoryT;
  locale: SupportedLocale;
  nowMs: number;
}

const MINUS = "−";

function ofKind(items: readonly WalletActivityItem[], kind: HistoryKind): WalletActivityItem[] {
  const matching = items.filter((i) =>
    kind === "cash" ? i.type === "cash" : i.type === "item" && i.itemKind === kind,
  );
  return matching.sort((a, b) => b.at.localeCompare(a.at));
}

function describe(
  item: WalletActivityItem,
  t: HistoryT,
  locale: SupportedLocale,
): { title: string; detail: string } {
  if (item.type === "cash") {
    const amount = formatMoney(asDisplayIdr(Math.abs(item.amountMinor)), item.currency);
    const label =
      item.label !== undefined && (item.kind === "earn" || item.kind === "outlet_spend")
        ? t(`holdings.history.cash.${item.kind}Label`, { label: item.label })
        : t(`holdings.history.cash.${item.kind}`);
    return { title: `${item.amountMinor < 0 ? MINUS : "+"}${amount}`, detail: label };
  }
  const count =
    item.quantity > 1
      ? ` ${t("holdings.quantity", { count: new Intl.NumberFormat(locale).format(item.quantity) })}`
      : "";
  const withAvatar =
    item.counterpartAvatar !== undefined && (item.event === "sent" || item.event === "received");
  const detail = withAvatar
    ? t(`holdings.history.event.${item.event}With`, { avatar: item.counterpartAvatar ?? "" })
    : t(`holdings.history.event.${item.event}`);
  return { title: `${item.title}${count}`, detail };
}

/** One holding's history, newest first. Server-rendered inside its card: no client code. */
export function HoldingHistory({ kind, activity, t, locale, nowMs }: HoldingHistoryProps) {
  if (activity === null) return null;
  const rows = ofKind(activity.items, kind);
  return (
    <details className="text-body-sm font-sans">
      <summary className="w-fit cursor-pointer text-label font-semibold text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
        {t("holdings.history.summary")}
      </summary>
      {rows.length === 0 ? (
        <p className="mt-2 text-fg-muted">{t("holdings.history.empty")}</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {rows.map((row, index) => {
            const { title, detail } = describe(row, t, locale);
            return (
              <li key={`${row.at}-${String(index)}`} className="flex flex-col">
                <span className="font-semibold text-fg">{title}</span>
                <span className="text-fg-muted">
                  {detail} · {formatShortDate(row.at, locale, nowMs)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}
