"use client";

import dynamic from "next/dynamic";
import { IDENTITY_CHECK_REQUIRED } from "@yourtal/contracts/identity/identity-check-code";
import { Button } from "@yourtal/ui/button";
import { IdentityCheckPrompt } from "./identity-check-prompt";
import { identityCheckKey, nonEarningReasonKey } from "./non-earning-reason";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import { getFormatPlayerTranslator } from "./player-format-i18n";
import type { SupportedLocale } from "./player-i18n";
import { PlayIcon } from "./player-icons";
import type { UseWatchEarnSession } from "./use-watch-earn-session";

const ResumePrompt = dynamic(() => import("./resume-prompt").then((mod) => mod.ResumePrompt), {
  ssr: false,
});

export interface StaticAdOverlaysProps {
  session: Pick<UseWatchEarnSession, "phase" | "start" | "watchWithoutEarning" | "chooseResume">;
  /** Names the start button, e.g. "View <title>". */
  startLabel: string;
  format: AdFormat;
  locale: SupportedLocale;
}

/**
 * What the video player draws over its box, for image and audio: the
 * Sponsored label, the start button, the resume offer and the "this won't
 * earn" notice that comes before any content is shown.
 */
export function StaticAdOverlays({ session, startLabel, format, locale }: StaticAdOverlaysProps) {
  const t = getFormatPlayerTranslator(locale, format);
  const { phase } = session;
  const showStart = phase.kind === "idle" || phase.kind === "starting" || phase.kind === "failed";
  return (
    <>
      <span className="pointer-events-none absolute top-2 left-2 z-10 rounded-control bg-overlay px-1.5 py-0.5 text-caption font-sans font-medium text-white">
        {t("sponsoredLabel")}
      </span>

      {phase.kind === "resume_prompt" ? (
        <ResumePrompt
          positionSeconds={phase.resumeAtSeconds}
          onChoose={session.chooseResume}
          locale={locale}
          t={t}
        />
      ) : null}

      {showStart ? (
        // eslint-disable-next-line yt-b/prefer-primitives -- a full-bleed absolute hit target over the content itself, not a styled control (same as video-player's start overlay).
        <button
          type="button"
          onClick={() => void session.start()}
          disabled={phase.kind === "starting"}
          aria-label={startLabel}
          className="absolute inset-0 flex items-center justify-center bg-fg/40 text-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
        >
          <PlayIcon className="h-14 w-14" />
        </button>
      ) : null}

      {phase.kind === "refused" ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-fg/85 p-4 text-center text-canvas">
          <p role="status" className="text-base font-sans font-semibold">
            {t("refusal.title")}
          </p>
          <p className="text-sm font-sans">
            {t(
              `refusal.reasons.${
                phase.reason === IDENTITY_CHECK_REQUIRED
                  ? identityCheckKey(phase.identityCheck)
                  : nonEarningReasonKey(phase.reason)
              }`,
            )}
          </p>
          {phase.reason === IDENTITY_CHECK_REQUIRED ? (
            <IdentityCheckPrompt missing={phase.identityCheck ?? []} locale={locale} />
          ) : (
            <p className="text-sm font-sans">{t("refusal.noPoints")}</p>
          )}
          <Button type="button" size="sm" onClick={() => void session.watchWithoutEarning()}>
            {t("refusal.watchAnyway")}
          </Button>
        </div>
      ) : null}
    </>
  );
}
