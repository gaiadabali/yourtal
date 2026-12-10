"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { StudioOutlet } from "@yourtal/contracts/reward/studio-outlet";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { Text } from "@yourtal/ui/text";
import { updateOutletAction } from "./outlets-actions";
import { worthAmount } from "./outlet-worth";

export interface OutletRowProps {
  outlet: StudioOutlet;
  businessId: string;
  canEdit: boolean;
  /** The district as a person reads it (suburbs), when known. */
  districtLabel: string;
  onEdit: () => void;
}

/** One outlet: where it is, what a dollar is worth there, and (for an editor) edit and on/off. */
export function OutletRow({ outlet, businessId, canEdit, districtLabel, onEdit }: OutletRowProps) {
  const t = useTranslations("studio.outlets");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);

  function toggle() {
    setErrorKey(null);
    startTransition(() => {
      void updateOutletAction(businessId, outlet.outletId, { active: !outlet.active }).then(
        (result) => {
          if (result.ok) return router.refresh();
          setErrorKey(t.has(`errors.${result.code}`) ? result.code : "failed");
        },
      );
    });
  }

  return (
    <li
      data-testid="studio-outlet"
      className="flex flex-col gap-2 rounded-card border border-border-subtle bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-title font-sans font-semibold text-fg">{outlet.name}</h3>
        <Badge variant={outlet.active ? "secondary" : "outline"}>
          {t(outlet.active ? "status.active" : "status.off")}
        </Badge>
      </div>
      <Text size="body-sm" tone="muted">
        {districtLabel}
      </Text>
      <Text size="body-sm">{t("worth", { amount: worthAmount(outlet.upliftBps) })}</Text>
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={onEdit} disabled={pending}>
            {t("edit")}
          </Button>
          <Button size="sm" variant="secondary" onClick={toggle} loading={pending}>
            {t(outlet.active ? "switchOff" : "switchOn")}
          </Button>
        </div>
      ) : null}
      {errorKey ? (
        <Text size="body-sm" tone="danger" role="alert">
          {t(`errors.${errorKey}`)}
        </Text>
      ) : null}
    </li>
  );
}
