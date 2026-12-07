import type { Region } from "@yourtal/contracts/region";
import { formatMoneyAmount } from "@yourtal/ui/money-amount";
import { REGION_TIME_ZONE } from "@/features/region/region-time-zone";

/**
 * Shared by competitions, the tender and the discount library. Dates use the region's own clock,
 * never the server's or the browser's, so the server render and the hydrated page agree.
 */
type Locale = "en-AU" | "id-ID";
type Currency = "AUD" | "IDR";

const FORMATTERS = Object.fromEntries(
  (["en-AU", "id-ID"] as const).flatMap((locale) =>
    (["AU", "ID"] as const).map((region) => [
      `${locale}/${region}`,
      new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: REGION_TIME_ZONE[region],
      }),
    ]),
  ),
) as Record<`${Locale}/${Region}`, Intl.DateTimeFormat>;

/** "19 Sep 2026, 12:00 pm" in the region's zone. */
export function formatWhen(iso: string, locale: string, region: Region): string {
  const key = `${locale === "id-ID" ? "id-ID" : "en-AU"}/${region}` as const;
  return FORMATTERS[key].format(new Date(iso));
}

/** An amount in the data's own currency, never the viewer's region. */
export function formatMinor(minor: number, currency: Currency, locale: string): string {
  return formatMoneyAmount(minor, currency, locale === "id-ID" ? "id-ID" : "en-AU");
}

/** A 64-character hex commitment, short enough to read: first 10, last 6. */
export function shortHash(hex: string): string {
  return hex.length <= 18 ? hex : `${hex.slice(0, 10)}…${hex.slice(-6)}`;
}

/** The region a currency belongs to (AUD is AU, IDR is ID). */
export function regionOfCurrency(currency: Currency): Region {
  return currency === "AUD" ? "AU" : "ID";
}
