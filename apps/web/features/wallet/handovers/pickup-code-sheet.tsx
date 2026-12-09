"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { PICKUP_CODE_TTL_MINUTES } from "@yourtal/contracts/reward/holding-handover";
import { Button } from "@yourtal/ui/button";
import { Notice } from "@yourtal/ui/notice";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@yourtal/ui/sheet";
import { VoucherQrCode } from "../voucher-qr-code";
import type { PickupView } from "./use-pickup-code";

export interface PickupCodeSheetProps {
  title: string;
  view: PickupView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNewCode: () => void;
}

/** m:ss, never negative. */
function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

/**
 * The one-time code the counter captures (WP3-T4): big, with the time it stops working in view
 * and a plain line that it is shown once. The QR carries the same code for a scanning counter;
 * screen readers get the text code, so the QR is hidden from them.
 */
export function PickupCodeSheet({
  title,
  view,
  open,
  onOpenChange,
  onNewCode,
}: PickupCodeSheetProps) {
  const t = useTranslations("handovers");
  const format = useFormatter();
  const expiresMs = view.kind === "ready" ? Date.parse(view.expiresAt) : null;
  const now = useNow(open && expiresMs !== null);
  const expired = expiresMs !== null && expiresMs <= now;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" closeLabel={t("pickup.close")}>
        <SheetHeader>
          <SheetTitle>{t("pickup.title")}</SheetTitle>
          <SheetDescription>{t("pickup.intro", { title })}</SheetDescription>
        </SheetHeader>
        {view.kind === "loading" ? (
          <p role="status" className="text-body-sm text-fg-muted">
            {t("pickup.loading")}
          </p>
        ) : null}
        {view.kind === "error" ? <Notice tone="danger">{t(`error.${view.key}`)}</Notice> : null}
        {view.kind === "ready" ? (
          <div className="flex flex-col items-center gap-3">
            <p className="text-body-sm text-fg-muted">{t("pickup.codeLabel")}</p>
            <p
              data-testid="pickup-code"
              className={`break-all text-center font-mono text-headline tracking-[0.2em] ${expired ? "text-fg-subtle line-through" : "text-fg"}`}
            >
              {view.code}
            </p>
            {expired ? (
              <Notice tone="warning">{t("pickup.expired")}</Notice>
            ) : (
              <>
                <p className="text-center text-body-sm text-fg">
                  {t("pickup.expires", {
                    minutes: PICKUP_CODE_TTL_MINUTES,
                    time: format.dateTime(new Date(view.expiresAt), { timeStyle: "short" }),
                  })}{" "}
                  <span className="font-semibold tabular-nums">
                    {t("pickup.timeLeft", { time: clock((expiresMs ?? now) - now) })}
                  </span>
                </p>
                <div aria-hidden="true">
                  <VoucherQrCode
                    payload={view.code}
                    label={t("pickup.qrLabel")}
                    code={view.code}
                    fallbackLabel={t("pickup.qrFallback")}
                  />
                </div>
              </>
            )}
            <p className="text-center text-body-sm text-fg-muted">{t("pickup.shownOnce")}</p>
          </div>
        ) : null}
        <SheetFooter>
          {expired || view.kind === "error" ? (
            <Button onClick={onNewCode}>{t("pickup.newCode")}</Button>
          ) : null}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("pickup.close")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
