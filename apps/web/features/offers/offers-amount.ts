import { minorFromInput } from "@/features/studio/boost/money-input";

/**
 * A typed amount to integer minor units. AUD takes dollars and cents ("12.50"); IDR takes whole
 * rupiah, and a "." there is a thousands separator ("500.000"), as people write it. Anything
 * else is `null`.
 */
export function parseTypedAmount(text: string, currency: "AUD" | "IDR"): number | null {
  return minorFromInput(currency === "IDR" ? text.replace(/\./g, "") : text, currency);
}
