"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@yourtal/ui/button";
import { Text } from "@yourtal/ui/text";
import type { StaffCompetitionErrorKey } from "./competition-errors";
import { drawGodDrawAction } from "./staff-competitions-actions";

/** Draw one closed GOD draw. A draw runs once, so a second click gets the API's "already drawn". */
export function StaffGodDrawButton({
  competitionId,
  title,
}: {
  readonly competitionId: string;
  readonly title: string;
}) {
  const t = useTranslations("staff.competitions");
  const router = useRouter();
  const [errorKey, setErrorKey] = useState<StaffCompetitionErrorKey | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        type="button"
        variant="secondary"
        loading={pending}
        aria-label={t("godDraw.drawAria", { title })}
        onClick={() => {
          setErrorKey(null);
          startTransition(() => {
            void drawGodDrawAction(competitionId).then((result) => {
              if (result.ok) router.refresh();
              else setErrorKey(result.errorKey);
            });
          });
        }}
      >
        {t("godDraw.draw")}
      </Button>
      {errorKey === null ? null : (
        <Text size="body-sm" tone="danger" role="alert">
          {t(`errors.${errorKey}`)}
        </Text>
      )}
    </div>
  );
}
