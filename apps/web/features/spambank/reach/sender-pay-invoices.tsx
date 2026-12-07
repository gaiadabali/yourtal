"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@yourtal/ui/button";
import { Notice } from "@yourtal/ui/notice";
import { Text } from "@yourtal/ui/text";
import { newIdempotencyKey } from "./reach-format";
import { payInvoiceAction } from "./sender-pay-actions";
import type { SenderPayOutcome } from "./sender-pay-data";

/** An open invoice as the page shows it: the amount and date are worded on the server. */
export interface PayableInvoice {
  readonly ref: string;
  readonly priceLabel: string;
  readonly expiresLabel: string;
}

/** Outcomes after which paying again makes no sense. */
const FINAL: readonly SenderPayOutcome[] = [
  "paid",
  "already_paid",
  "expired",
  "void",
  "blocked",
  "not_found",
  "invalid_link",
];

/** The open invoices, each with its own Pay button. Payment is simulated; the key is new on every press. */
export function SenderPayInvoices({
  domain,
  sig,
  invoices,
}: {
  readonly domain: string;
  readonly sig: string;
  readonly invoices: readonly PayableInvoice[];
}) {
  const t = useTranslations("spambank.senderPay");
  const [outcomes, setOutcomes] = useState<Record<string, SenderPayOutcome>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function pay(ref: string) {
    setBusy(ref);
    const outcome = await payInvoiceAction(domain, sig, ref, newIdempotencyKey()).catch(
      (): SenderPayOutcome => "unavailable",
    );
    setBusy(null);
    setOutcomes((cur) => ({ ...cur, [ref]: outcome }));
  }

  return (
    <ul className="flex flex-col gap-3" data-testid="sender-invoices">
      {invoices.map((invoice) => {
        const outcome = outcomes[invoice.ref];
        const settled = outcome !== undefined && FINAL.includes(outcome);
        return (
          <li
            key={invoice.ref}
            className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <Text as="span" className="font-semibold tabular-nums">
                {invoice.priceLabel}
              </Text>
              <Text as="span" size="caption" tone="muted">
                {t("reference", { ref: invoice.ref })}
                {" · "}
                {t("payBy", { date: invoice.expiresLabel })}
              </Text>
            </div>
            {outcome !== undefined ? (
              <Notice
                tone={outcome === "paid" || outcome === "already_paid" ? "success" : "warning"}
              >
                {t(`outcome.${outcome}`)}
              </Notice>
            ) : null}
            {settled ? null : (
              <Button
                className="self-start"
                loading={busy === invoice.ref}
                disabled={busy !== null}
                aria-label={t("payAria", { price: invoice.priceLabel, ref: invoice.ref })}
                onClick={() => void pay(invoice.ref)}
              >
                {t("pay", { price: invoice.priceLabel })}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
