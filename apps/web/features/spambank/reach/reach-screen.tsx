"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { MemberReachOverview, MemberSenders } from "@yourtal/contracts/spambank/reach";
import { Heading } from "@yourtal/ui/heading";
import { Notice } from "@yourtal/ui/notice";
import { Text } from "@yourtal/ui/text";
import { ReachEarnings } from "./reach-earnings";
import { ReachInvoices } from "./reach-invoices";
import { ReachPrice } from "./reach-price";
import { ReachSenders } from "./reach-senders";

/**
 * Pay to reach, for the signed-in member: price to open, what senders paid (simulated), the invoices
 * raised for their mail, and the senders they can vote to block. `senders` is `null` when only that
 * read failed, so the rest of the screen still works.
 */
export function ReachScreen({
  initial,
  senders,
}: {
  initial: MemberReachOverview;
  senders: MemberSenders | null;
}) {
  const t = useTranslations("spambank.reach");
  const [overview, setOverview] = useState(initial);
  return (
    <div className="flex flex-col gap-8" data-testid="reach-screen">
      <header className="flex flex-col gap-1">
        <Heading level={1} size="headline">
          {t("heading")}
        </Heading>
        <Text tone="muted" className="max-w-[62ch]">
          {t("intro")}
        </Text>
        <Text size="caption" tone="muted">
          {t("simulatedNote")}
        </Text>
      </header>
      <ReachPrice overview={overview} onOverview={setOverview} />
      <ReachEarnings overview={overview} />
      <ReachInvoices invoices={overview.invoices} />
      {senders === null ? (
        <Notice tone="warning">{t("sendersFailed")}</Notice>
      ) : (
        <ReachSenders initial={senders} />
      )}
    </div>
  );
}
