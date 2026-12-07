"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Notice } from "@yourtal/ui/notice";
import { StaffReasonDialogButton } from "../staff-reason-dialog-button";
import { decideBlockAction } from "./spambank-blocks-actions";

/** Lift or uphold one block, each with a recorded reason. A courtesy for `ops`: the API enforces. */
export function SpambankBlockActions({ domain }: { readonly domain: string }) {
  const t = useTranslations("staff.spambank.blocks");
  const tc = useTranslations("staff");
  const router = useRouter();
  const [error, setError] = useState(false);

  async function decide(outcome: "lift" | "uphold", reason: string): Promise<boolean> {
    const result = await decideBlockAction(domain, outcome, reason);
    setError(!result.ok);
    if (result.ok) router.refresh();
    return result.ok;
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {error ? <Notice tone="danger">{tc("errors.actionFailed")}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <StaffReasonDialogButton
          triggerLabel={t("lift")}
          triggerAriaLabel={t("liftAria", { domain })}
          dialogTitle={t("liftTitle", { domain })}
          dialogBody={t("liftBody")}
          submitLabel={t("lift")}
          onSubmit={(reason) => decide("lift", reason)}
        />
        <StaffReasonDialogButton
          triggerLabel={t("uphold")}
          triggerAriaLabel={t("upholdAria", { domain })}
          triggerVariant="secondary"
          dialogTitle={t("upholdTitle", { domain })}
          dialogBody={t("upholdBody")}
          submitLabel={t("uphold")}
          onSubmit={(reason) => decide("uphold", reason)}
        />
      </div>
    </div>
  );
}
