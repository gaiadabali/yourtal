"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { PrizeClaimStep, VaultPrize } from "@yourtal/contracts/reward/prize-vault";
import { Button } from "@yourtal/ui/button";
import { Notice } from "@yourtal/ui/notice";
import { DemoBadge } from "@/features/shell/demo-badge";
import { claimPrizeAction } from "../wallet-plus-actions";
import { formatShortDate, type SupportedLocale } from "../wallet-format";

const STEPS: readonly PrizeClaimStep[] = ["to_claim", "with_business", "received"];

function Steps({ current }: { current: PrizeClaimStep }) {
  const t = useTranslations("walletExtras.prizes");
  const at = STEPS.indexOf(current);
  return (
    <ol aria-label={t("stepsLabel")} className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm">
      {STEPS.map((step, index) => (
        <li
          key={step}
          {...(step === current ? { "aria-current": "step" as const } : {})}
          className={
            step === current
              ? "font-semibold text-fg"
              : index < at
                ? "text-fg-muted"
                : "text-fg-subtle"
          }
        >
          {index + 1}. {t(`step.${step}`)}
          {step === current ? <span className="sr-only"> {t("current")}</span> : null}
        </li>
      ))}
    </ol>
  );
}

function PrizeCard({ prize }: { prize: VaultPrize }) {
  const t = useTranslations("walletExtras.prizes");
  const common = useTranslations("walletExtras.common");
  const locale = useLocale() as SupportedLocale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const live = prize.state === "ready";
  const action =
    prize.step === "to_claim"
      ? ({ kind: "confirm_details", label: t("confirm") } as const)
      : prize.step === "with_business"
        ? ({ kind: "mark_received", label: t("markReceived") } as const)
        : null;

  function run(kind: "confirm_details" | "mark_received") {
    setFailed(false);
    startTransition(async () => {
      const result = await claimPrizeAction(prize.holdingId, kind);
      if (!result.ok) return setFailed(true);
      router.refresh();
    });
  }

  return (
    <li className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4 font-sans">
      <div className="flex flex-col">
        <h3 className="text-body font-semibold text-fg">{prize.title}</h3>
        {prize.businessName ? (
          <p className="text-body-sm text-fg-muted">
            {t("from", { business: prize.businessName })}
          </p>
        ) : null}
      </div>
      {prize.simulated ? <DemoBadge caption="draw" /> : null}
      <Steps current={prize.step} />
      {prize.state !== "ready" ? (
        <p className="text-body-sm font-semibold text-fg">{t(`state.${prize.state}`)}</p>
      ) : (
        <p className="text-body-sm text-fg-muted">
          {prize.claimBy && prize.daysLeft !== null
            ? `${t("claimBy", { date: formatShortDate(prize.claimBy, locale) })} · ${t("daysLeft", { days: prize.daysLeft })}`
            : t("noEnd")}
        </p>
      )}
      {live && action ? (
        <div className="flex flex-col gap-2">
          {prize.step === "to_claim" ? (
            <p className="text-body-sm text-fg-muted">{t("confirmHelp")}</p>
          ) : null}
          <Button
            className="w-fit"
            loading={pending}
            onClick={() => run(action.kind)}
            aria-label={t("actionLabel", { action: action.label, title: prize.title })}
          >
            {action.label}
          </Button>
        </div>
      ) : null}
      {failed ? <Notice tone="danger">{common("failed")}</Notice> : null}
    </li>
  );
}

/** Every prize with its claim steps, the date it lapses and the one action that moves it on. */
export function PrizeVaultList({ prizes }: { prizes: readonly VaultPrize[] }) {
  const t = useTranslations("walletExtras.prizes");
  if (prizes.length === 0) {
    return <p className="text-body font-sans text-fg-muted">{t("none")}</p>;
  }
  // Prizes still to act on first, then by how soon they lapse.
  const sorted = [...prizes].sort(
    (a, b) =>
      Number(b.state === "ready") - Number(a.state === "ready") ||
      (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity),
  );
  return (
    <ul className="flex flex-col gap-3">
      {sorted.map((prize) => (
        <PrizeCard key={prize.holdingId} prize={prize} />
      ))}
    </ul>
  );
}
