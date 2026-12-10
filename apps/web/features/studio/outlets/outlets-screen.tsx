"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { StudioOutlet } from "@yourtal/contracts/reward/studio-outlet";
import { Notice } from "@yourtal/ui/notice";
import { Text } from "@yourtal/ui/text";
import { OutletsList } from "./outlets-list";

export interface OutletsScreenProps {
  /** False while PARTNER_OUTLETS is off: a plain note instead of the page. */
  available: boolean;
  /** Outlets run in Australia only; a business elsewhere gets a plain note. */
  australian: boolean;
  outlets: readonly StudioOutlet[];
  businessId: string;
  canEdit: boolean;
  /** More sections for this page (settlements, later), shown under the list. */
  children?: ReactNode;
}

/** Studio → Outlets: where members spend their cash, and the extra the business adds. */
export function OutletsScreen({
  available,
  australian,
  outlets,
  businessId,
  canEdit,
  children,
}: OutletsScreenProps) {
  const t = useTranslations("studio.outlets");
  if (!australian) return <Notice tone="info">{t("australiaOnly")}</Notice>;
  if (!available) return <Notice tone="info">{t("notAvailable")}</Notice>;
  return (
    <div className="flex flex-col gap-8">
      <Text size="body-sm" tone="muted">
        {t("fundedNote")}
      </Text>
      <OutletsList outlets={outlets} businessId={businessId} canEdit={canEdit} />
      {children}
    </div>
  );
}
