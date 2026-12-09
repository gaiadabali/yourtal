"use client";

import { useEffect, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { WalletTermsFeature } from "@yourtal/contracts/reward/wallet-terms";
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
import { acceptWalletTermsAction, loadWalletTermsAction } from "./wallet-terms-actions";

export interface TermsAcceptSheetProps {
  feature: WalletTermsFeature;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once the member has accepted; the caller then asks them to submit again. */
  onAccepted: () => void;
}

type View =
  | { kind: "loading" }
  | { kind: "ready"; version: string }
  | { kind: "unavailable" }
  | { kind: "changed"; version: string };

/**
 * Shown when the API refuses `terms_not_accepted` (WP1-T9, OD-5). It links the terms page, then
 * posts the version the member was shown, so an update between reading and accepting is refused
 * and read again. It does not retry the refused request: the member submits again.
 */
export function TermsAcceptSheet({
  feature,
  open,
  onOpenChange,
  onAccepted,
}: TermsAcceptSheetProps) {
  const t = useTranslations("walletExtras.terms");
  const locale = useLocale();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [pending, startTransition] = useTransition();
  const termsHref = `/${locale === "id-ID" ? "id" : "au"}/wallet-terms`;

  useEffect(() => {
    if (!open) return;
    let current = true;
    setView({ kind: "loading" });
    void loadWalletTermsAction().then((result) => {
      if (!current) return;
      setView(
        result.ok && result.value.published && result.value.version !== null
          ? { kind: "ready", version: result.value.version }
          : { kind: "unavailable" },
      );
    });
    return () => {
      current = false;
    };
  }, [open]);

  function accept(version: string) {
    startTransition(async () => {
      const result = await acceptWalletTermsAction(feature, version);
      if (result.ok) return onAccepted();
      if (result.code !== "terms_version_mismatch") return setView({ kind: "unavailable" });
      const fresh = await loadWalletTermsAction();
      setView(
        fresh.ok && fresh.value.version !== null
          ? { kind: "changed", version: fresh.value.version }
          : { kind: "unavailable" },
      );
    });
  }

  const version = view.kind === "ready" || view.kind === "changed" ? view.version : null;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" closeLabel={t("close")}>
        <SheetHeader>
          <SheetTitle>{t("title")}</SheetTitle>
          <SheetDescription>{t(`intro.${feature}`)}</SheetDescription>
        </SheetHeader>
        {view.kind === "loading" ? (
          <p className="text-body-sm text-fg-muted">{t("loading")}</p>
        ) : null}
        {view.kind === "unavailable" ? <Notice tone="warning">{t("notPublished")}</Notice> : null}
        {view.kind === "changed" ? <Notice tone="info">{t("changed")}</Notice> : null}
        {version === null ? null : (
          <div className="flex flex-col gap-2">
            <a
              href={termsHref}
              target="_blank"
              rel="noopener"
              className="w-fit text-label font-sans font-semibold text-accent-text hover:underline"
            >
              {t("readTerms")}
            </a>
            <p className="text-body-sm text-fg-muted">{t("version", { version })}</p>
          </div>
        )}
        <SheetFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          {version === null ? null : (
            <Button loading={pending} onClick={() => accept(version)}>
              {t("accept")}
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
