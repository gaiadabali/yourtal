"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { MemberGodDraw } from "@yourtal/contracts/competition/god-draw";
import { DemoBadgeView } from "@/features/shell/demo-badge";
import { getDemoTranslator } from "@/features/shell/demo-i18n";
import { godDrawStatusAction } from "./god-draw-actions";
import { getPlayerTranslator, type SupportedLocale } from "./player-i18n";

export interface GodDrawNoteProps {
  locale: SupportedLocale;
  /** Tests pass the status in; the player reads it once after the earn moment. */
  initial?: MemberGodDraw | null;
}

/**
 * WP5-T3: the finish screen's line about GOD's draw. Entered: which state's draw, with the Demo
 * badge while it runs without a permit. No area: asks them to set it. Otherwise (switched off,
 * no draw open) it shows nothing.
 */
export function GodDrawNote({ locale, initial }: GodDrawNoteProps) {
  const [draw, setDraw] = useState<MemberGodDraw | null>(initial ?? null);

  useEffect(() => {
    if (initial !== undefined) return;
    let live = true;
    godDrawStatusAction()
      .then((status) => {
        if (live) setDraw(status);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [initial]);

  if (draw === null) return null;
  const t = getPlayerTranslator(locale);
  if (draw.status === "entered" && draw.jurisdiction !== null) {
    const demo = getDemoTranslator(locale);
    return (
      <div className="flex flex-col items-center gap-2 text-center">
        <p className="text-sm font-sans text-fg">
          {draw.jurisdiction === "ID"
            ? t("godDraw.enteredNoState")
            : t("godDraw.entered", { state: draw.jurisdiction })}
        </p>
        {draw.simulated ? <DemoBadgeView label={demo("badge")} caption={demo("draw")} /> : null}
        <p className="text-sm font-sans text-fg-muted">{t("godDraw.noPrize")}</p>
      </div>
    );
  }
  if (draw.status === "needs_area") {
    return (
      <p className="text-sm font-sans text-fg-muted text-center">
        {t("godDraw.needsArea")}{" "}
        <Link href="/me" className="underline underline-offset-2">
          {t("godDraw.setArea")}
        </Link>
      </p>
    );
  }
  if (draw.status === "area_unclear") {
    return (
      <p className="text-sm font-sans text-fg-muted text-center">{t("godDraw.areaUnclear")}</p>
    );
  }
  return null;
}
