"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@yourtal/ui/button";
import { PointsChip } from "@yourtal/ui/points-chip";
import { formatFeedCash, formatFeedPoints, type FeedLocale } from "./feed-terms";
import type { useQuickEarn } from "./use-quick-earn";
import type { CashAmount } from "@/features/campaign/campaign-reward-cash";
import { IdentityCheckPrompt } from "@/features/player/identity-check-prompt";
import { identityCheckKey } from "@/features/player/non-earning-reason";

// Lazy, like the player: hls.js (~170 KB gz) stays out of the feed's initial JS.
const HlsAttacher = dynamic(
  () => import("@/features/player/hls-attacher").then((mod) => mod.HlsAttacher),
  { ssr: false },
);

type QuickEarnState = ReturnType<typeof useQuickEarn>;

const HLS_HEIGHT = 540;

export interface QuickEarnVideoProps {
  earn: QuickEarnState;
  title: string;
  /** The feed item is on screen; swiping away pauses the session. */
  active: boolean;
}

/** The reward session's own player, replacing the teaser while it runs (11.4.b). */
export function QuickEarnVideo({ earn, title, active }: QuickEarnVideoProps) {
  const t = useTranslations("feed");
  const { phase, finish, videoRef } = earn;
  const [nativeHls, setNativeHls] = useState<boolean | null>(null);

  // Probed on a detached element: this runs before the session's own <video> exists.
  useEffect(() => {
    setNativeHls(
      document.createElement("video").canPlayType("application/vnd.apple.mpegurl") !== "",
    );
  }, []);

  useEffect(() => {
    if (!active) videoRef.current?.pause();
  }, [active, videoRef]);

  if (phase.kind !== "watching") return null;
  return (
    <div className="absolute inset-0 z-10 bg-black">
      <video
        ref={videoRef}
        className="h-full w-full object-contain"
        playsInline
        autoPlay
        aria-label={title}
        src={nativeHls === true ? phase.manifestUrl : undefined}
        onEnded={() => void finish()}
      />
      {nativeHls === false ? (
        <HlsAttacher videoRef={videoRef} src={phase.manifestUrl} desiredHeight={HLS_HEIGHT} />
      ) : null}
      <p className="absolute inset-x-3 top-3 rounded-control bg-overlay px-3 py-1.5 text-center text-caption font-sans text-white">
        {t("earn.watching")}
      </p>
    </div>
  );
}

export interface QuickEarnActionProps {
  earn: QuickEarnState;
  rewardPoints: number;
  /** The cash this campaign pays; the button then says "Earn AUD $5.00" and points are the small print. */
  rewardCash?: CashAmount | null | undefined;
  locale: FeedLocale;
}

/** Earn button, then the earn moment: "+N pts earned, pending, unlocks <date>". */
export function QuickEarnAction({ earn, rewardPoints, rewardCash, locale }: QuickEarnActionProps) {
  const t = useTranslations("feed");
  const format = useFormatter();
  const { phase, start } = earn;

  if (phase.kind === "earned") {
    return (
      <div role="status" className="flex flex-col items-start gap-1">
        {phase.cash ? (
          <span className="font-display text-title font-bold">
            {t("earn.earnedCash", { cash: formatFeedCash(locale, phase.cash) })}
          </span>
        ) : null}
        <PointsChip
          value={phase.points}
          prefix="+"
          size="lg"
          locale={locale}
          aria-label={t("earn.earned", { points: formatFeedPoints(locale, phase.points) })}
        />
        {phase.unlockAt ? (
          <span className="text-caption font-sans text-white">
            {t("earn.unlocks", {
              date: format.dateTime(new Date(phase.unlockAt), { dateStyle: "medium" }),
            })}
          </span>
        ) : null}
      </div>
    );
  }

  if (phase.kind === "not_earning") {
    // F126: an account without the identity check is asked for it first.
    if (phase.identityCheck !== undefined) {
      return (
        <div role="status" className="flex flex-col items-start gap-2 text-white">
          <p className="text-body-sm font-sans">
            {t(`earn.${identityCheckKey(phase.identityCheck)}`)}
          </p>
          <IdentityCheckPrompt missing={phase.identityCheck} locale={locale} />
        </div>
      );
    }
    return (
      <p role="status" className="text-body-sm font-sans text-white">
        {phase.alreadyEarned ? t("earn.alreadyEarned") : t("earn.notEarning")}
      </p>
    );
  }

  if (phase.kind === "watching") return null;

  const busy = phase.kind === "starting" || phase.kind === "claiming";
  const label =
    phase.kind === "starting"
      ? t("earn.starting")
      : phase.kind === "claiming"
        ? t("earn.claiming")
        : phase.kind === "failed"
          ? t("earn.retry")
          : rewardCash
            ? t("item.earnCash", { cash: formatFeedCash(locale, rewardCash) })
            : t("item.earn", { points: formatFeedPoints(locale, rewardPoints) });
  return (
    <div className="flex flex-col items-start gap-1">
      {phase.kind === "failed" ? (
        <span role="alert" className="text-caption font-sans text-white">
          {t("earn.failed")}
        </span>
      ) : null}
      <Button size="lg" onClick={() => void start()} disabled={busy} aria-busy={busy}>
        {label}
      </Button>
    </div>
  );
}
