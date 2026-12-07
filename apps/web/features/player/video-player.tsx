"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import type { Campaign } from "@yourtal/contracts/campaign";
import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import type { PublicListing } from "@yourtal/contracts/listing";
import { Button } from "@yourtal/ui/button";
import { AccrualIndicator } from "./accrual-indicator";
import {
  EarnMoment,
  IdentityCheckPrompt,
  NotEarningMoment,
  SpendAtBrand,
  UpNextCard,
} from "./after-watch-lazy";
import { ChapterTrack } from "./chapter-track";
import { CaptionsToggle } from "./captions-toggle";
import { CheckpointStage, PLAYER_BOX_CLASS } from "./checkpoint-stage";
import { videoBoxStyle } from "./video-box";
import { identityCheckKey, nonEarningReasonKey } from "./non-earning-reason";
import { IDENTITY_CHECK_REQUIRED } from "@yourtal/contracts/identity/identity-check-code";
import { playerChapters } from "./player-chapters";
import { PlayIcon } from "./player-icons";
import { getPlayerTranslator, type SupportedLocale } from "./player-i18n";
import { QuizRetrySection } from "./quiz-retry-section-lazy";
import { TermsCard } from "./terms-card";
import { useCaptions } from "./use-captions";
import { useWatchEarnSession } from "./use-watch-earn-session";
// 12.2.e: the same hook the in-feed reward loop uses (12.2.b) -- reused
// here rather than duplicated, since the counting logic (foreground-only,
// one nudge, never a repeat) is identical for both players. `features/feed`
// owns the file; this is a plain cross-feature import, the same pattern
// `features/feed/quick-earn.tsx` already uses for `features/player`.
import { useWatchTimeReminder } from "@/features/feed/use-watch-time-reminder";

// Loaded on intent only, never server-rendered — see hls-attacher.tsx's own
// doc comment. The session's manifest URL does not exist until `start()`
// resolves, so this can only ever mount after a real user tap anyway.
const HlsAttacher = dynamic(() => import("./hls-attacher").then((mod) => mod.HlsAttacher), {
  ssr: false,
});
// The question only shows once playback reaches it (at the end, for current terms), so it is
// fetched as playback starts (below) rather than in the first load.
const loadCheckpointOverlay = () =>
  import("./checkpoint-overlay").then((mod) => mod.CheckpointOverlay);
const CheckpointOverlay = dynamic(loadCheckpointOverlay);
const ResumePrompt = dynamic(() => import("./resume-prompt").then((mod) => mod.ResumePrompt), {
  ssr: false,
});

const HLS_HEIGHT = 720;

export interface VideoPlayerProps {
  campaign: Campaign;
  terms: CampaignTerms;
  /** No default (6.1.c) — every child's copy and point formatting depends on this. */
  locale: SupportedLocale;
  /** 11.5.c: the completion screen's Up Next — one other still-live campaign from this channel, or `null` when there is none. Never autoplayed. */
  upNext?: Campaign | null;
  /** 11.5.c: the funder's own store listings, "Spend at <brand>" on the completion screen. */
  vouchers?: readonly PublicListing[];
  /** 12.2.e: gates the teen-only watch-time reminder below. Defaults to `false` -- widens what already rendered, never narrows it, same convention as `feed-data.ts`'s own `ageBand` fallback. */
  isTeen?: boolean;
}

/**
 * The long-form watch page's player (11.5.b), wired to the real server
 * session (`use-watch-earn-session.ts`) instead of the mock, client-side
 * accrual this component used to run — see that hook's own header for why.
 *
 * Deliberately smaller than the machinery it replaces: native `<video
 * controls>` for play/pause/seek, no chapters, quality tiers or resume
 * offer. Those are `open-view-player.tsx`'s territory (a different, still-
 * live flow this file does not touch) and 11.5's own "polish only if time
 * remains" — the founder's ask for this pass is the reward loop itself:
 * real playback, a real paused question, a real earn moment.
 */
export function VideoPlayer({
  campaign,
  terms,
  locale,
  upNext = null,
  vouchers = [],
  isTeen = false,
}: VideoPlayerProps) {
  const t = getPlayerTranslator(locale);
  const {
    phase,
    questionTimedOut,
    videoRef,
    start,
    watchWithoutEarning,
    chooseResume,
    answer,
    finish,
    keepPlayed,
    watchAgain,
  } = useWatchEarnSession(campaign.id);
  const captions = useCaptions(videoRef, campaign.captionsUrl !== null);
  const [nativeHls, setNativeHls] = useState<boolean | null>(null);
  const [currentSeconds, setCurrentSeconds] = useState(0);
  const [videoError, setVideoError] = useState(false);
  /** Bumped by Retry: a fresh hls.js instance, since one that hit a fatal error does not recover by itself. */
  const [hlsAttempt, setHlsAttempt] = useState(0);
  const onHlsFatal = useCallback(() => setVideoError(true), []);
  // 12.2.e: a gentle, non-blocking nudge after ~45 continuous foreground
  // minutes -- teen-only, same threshold and "one nudge, never a nag" rule
  // as the feed's own (12.2.b). Never pauses or alters playback.
  const watchTimeReminder = useWatchTimeReminder(isTeen);
  // Once the server has said this view will not earn, the "earn N points"
  // terms would be a false promise, so they are not shown.
  const notEarning =
    phase.kind === "refused" ||
    phase.kind === "not_earning" ||
    ((phase.kind === "watching" || phase.kind === "resume_prompt") && !phase.earning);
  const maxPoints = terms.rewardPoints + terms.accuracyBonusPoints;
  const chapters = playerChapters(campaign);

  // Probed on a detached element, before the session's own <video> mounts
  // (the bug this exact check fixed for the in-feed player, 2fc73a9c).
  useEffect(() => {
    setNativeHls(
      document.createElement("video").canPlayType("application/vnd.apple.mpegurl") !== "",
    );
  }, []);

  const isWatching = phase.kind === "watching" || phase.kind === "checkpoint";
  useEffect(() => {
    if (isWatching) void loadCheckpointOverlay();
  }, [isWatching]);
  // The source and the server's coverage live through a question: dropping
  // them while the video is paused unmounted the player and, on resuming, it
  // started again from 0:00 (V24).
  const hasSource = phase.kind === "watching" || phase.kind === "checkpoint";
  const showStartOverlay =
    phase.kind === "idle" || phase.kind === "starting" || phase.kind === "failed";
  // 5.13.u: loaded behind the resume prompt too, so the frame shows instead of a dead player.
  const manifestUrl = hasSource || phase.kind === "resume_prompt" ? phase.manifestUrl : null;
  const coveredSeconds = hasSource ? phase.coveredSeconds : 0;
  const alreadyEarnedNotice =
    (phase.kind === "watching" || phase.kind === "resume_prompt") &&
    !phase.earning &&
    phase.nonEarningReason === "already_earned";
  const timedOutBonus =
    terms.scoringRule === "base_plus_accuracy_bonus" && terms.accuracyBonusPoints > 0;
  // Chapters are a progress/navigation device, never an accrual one (O-1) —
  // "reached" comes from server-confirmed coverage, same figure
  // AccrualIndicator already uses, never the raw playhead.
  const reachedChapterIndex = chapters.reduce(
    (reached, chapter, index) => (coveredSeconds >= chapter.startSeconds ? index : reached),
    -1,
  );

  return (
    <div className="flex flex-col gap-4">
      {watchTimeReminder.show ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-sunken px-4 py-3"
        >
          <p className="text-sm font-sans text-fg-muted">{t("watchTimeReminder.body")}</p>
          <Button type="button" size="sm" variant="secondary" onClick={watchTimeReminder.dismiss}>
            {t("watchTimeReminder.dismiss")}
          </Button>
        </div>
      ) : null}
      <CheckpointStage>
        <div className={PLAYER_BOX_CLASS} style={videoBoxStyle(campaign)}>
          <video
            ref={videoRef}
            className="h-full w-full object-contain"
            playsInline
            autoPlay={isWatching}
            // Off while a question is up: the native bar would show through it.
            controls={phase.kind === "watching"}
            poster={campaign.posterUrl}
            aria-label={campaign.title}
            src={manifestUrl !== null && nativeHls === true ? manifestUrl : undefined}
            onEnded={() => void finish()}
            onTimeUpdate={(event) => setCurrentSeconds(event.currentTarget.currentTime)}
            onError={() => setVideoError(true)}
          >
            {campaign.captionsUrl !== null ? (
              <track
                kind="captions"
                src={campaign.captionsUrl}
                srcLang={locale.slice(0, 2)}
                label={t("controls.captions")}
              />
            ) : null}
          </video>
          {manifestUrl !== null && nativeHls === false ? (
            <HlsAttacher
              key={hlsAttempt}
              videoRef={videoRef}
              src={manifestUrl}
              desiredHeight={HLS_HEIGHT}
              onFatalError={onHlsFatal}
            />
          ) : null}

          {campaign.captionsUrl !== null ? (
            <CaptionsToggle
              on={captions.on}
              onToggle={captions.toggle}
              label={t("controls.captions")}
            />
          ) : null}

          {/* 12.4.d/#9: every long-form campaign is funded by a business, so
            every player says so, plainly, in text -- never a colour alone.
            Always shown, not tied to any phase; a real (non-decorative)
            label, so it stays in the accessibility tree, not hidden from it. */}
          <span className="pointer-events-none absolute top-2 left-2 z-10 rounded-control bg-overlay px-1.5 py-0.5 text-caption font-sans font-medium text-white">
            {t("sponsoredLabel")}
          </span>

          {phase.kind === "resume_prompt" ? (
            <ResumePrompt
              positionSeconds={phase.resumeAtSeconds}
              onChoose={chooseResume}
              locale={locale}
            />
          ) : null}

          {showStartOverlay ? (
            // eslint-disable-next-line yt-b/prefer-primitives -- a full-bleed absolute hit target over the video itself, not a styled control (see video-player's prior version of this same element).
            <button
              type="button"
              onClick={() => void start()}
              disabled={phase.kind === "starting"}
              aria-label={t("controls.playCampaign", { title: campaign.title })}
              className="absolute inset-0 flex items-center justify-center bg-fg/40 text-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
            >
              <PlayIcon className="h-14 w-14" />
            </button>
          ) : null}

          {/* 1.6.l: a refused reward is told BEFORE any video plays. */}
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
              <Button type="button" size="sm" onClick={() => void watchWithoutEarning()}>
                {t("refusal.watchAnyway")}
              </Button>
            </div>
          ) : null}

          {videoError && isWatching ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-fg/70 p-4 text-center text-canvas">
              <p role="alert" className="text-sm font-sans">
                {t("errors.playbackFailed")}
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setVideoError(false);
                  keepPlayed();
                  if (nativeHls === false) setHlsAttempt((attempt) => attempt + 1);
                  else videoRef.current?.load();
                  videoRef.current?.play().then(
                    () => undefined,
                    () => undefined,
                  );
                }}
              >
                {t("errors.retry")}
              </Button>
            </div>
          ) : null}
        </div>

        {phase.kind === "checkpoint" ? (
          <CheckpointOverlay
            key={phase.question.id}
            question={phase.question}
            questionNumber={phase.checkpointIndex + 1}
            totalQuestions={phase.totalQuestions}
            answerTimerMs={phase.answerTimerMs}
            onAnswer={(selectedOptionId, timedOut, answeredBool) =>
              void answer(selectedOptionId, timedOut, answeredBool)
            }
            locale={locale}
          />
        ) : null}
      </CheckpointStage>

      {alreadyEarnedNotice ? (
        <p role="status" className="text-sm font-sans text-fg-muted">
          {t("earn.alreadyEarnedNotice")}
        </p>
      ) : null}

      {questionTimedOut && (phase.kind === "watching" || phase.kind === "claiming") ? (
        <p role="status" className="text-sm font-sans text-fg-muted">
          {t(timedOutBonus ? "checkpoint.timedOutBonus" : "checkpoint.timedOut")}
        </p>
      ) : null}

      {phase.kind === "failed" ? (
        <p role="alert" className="text-sm font-sans text-danger">
          {phase.unwatchedSeconds !== undefined
            ? t("errors.notFullyWatched", {
                minutes: Math.floor(phase.unwatchedSeconds / 60),
                seconds: phase.unwatchedSeconds % 60,
              })
            : phase.questionsUnanswered
              ? t("errors.questionsUnanswered")
              : t("errors.startFailed")}
        </p>
      ) : null}

      {/* 12.2.e: a kind explanation, not a retry button -- trying again does
          not help until quiet hours end (the long-form mirror of the feed's
          own `quiet_hours` phase, 12.2.b). `showStartOverlay` already
          excludes this phase, so no play button sits over it either. */}
      {phase.kind === "quiet_hours" ? (
        <p role="status" className="text-sm font-sans text-fg-muted">
          {t("quietHours.message")}
        </p>
      ) : null}

      {chapters.length > 0 && isWatching ? (
        <ChapterTrack
          chapters={chapters}
          reachedChapterIndex={reachedChapterIndex}
          currentSeconds={currentSeconds}
          onSelectChapter={(startSeconds) => {
            const video = videoRef.current;
            if (video) video.currentTime = startSeconds;
          }}
          locale={locale}
        />
      ) : null}

      {phase.kind === "watching" && phase.earning ? (
        <AccrualIndicator
          accruedPoints={
            phase.durationSeconds > 0 ? (coveredSeconds / phase.durationSeconds) * maxPoints : 0
          }
          totalPoints={maxPoints}
          // Not tracked precisely here (no native-control play/pause state
          // wiring in this simplified player) — always "playing" so the
          // pending-reward copy shows rather than the background-paused
          // one, which would be actively wrong most of the time.
          isPlaying
          isBackgrounded={false}
          locale={locale}
        />
      ) : null}

      {phase.kind === "claiming" ? (
        <p role="status" className="text-sm font-sans text-fg-muted">
          {t("earn.claiming")}
        </p>
      ) : null}
      {phase.kind === "earned" ? (
        <EarnMoment points={phase.points} unlockAt={phase.unlockAt} locale={locale} />
      ) : null}
      {phase.kind === "earned" && phase.firstAttempt !== undefined ? (
        <QuizRetrySection
          sessionId={phase.sessionId}
          firstAttempt={phase.firstAttempt}
          points={phase.points}
          retry={phase.retry ?? null}
          onWatchAgain={watchAgain}
          locale={locale}
        />
      ) : null}
      {phase.kind === "not_earning" ? (
        <NotEarningMoment
          reason={phase.reason}
          {...(phase.identityCheck === undefined ? {} : { identityCheck: phase.identityCheck })}
          locale={locale}
        />
      ) : null}

      {notEarning ? null : <TermsCard terms={terms} locale={locale} />}

      {/* 11.5.c: the completion screen only — Up Next and the funder's own
          vouchers never show before the video is actually finished, and
          Up Next is a tap-through link, never an autoplaying continuation. */}
      {phase.kind === "earned" || phase.kind === "not_earning" ? (
        <>
          {upNext !== null ? <UpNextCard campaign={upNext} locale={locale} /> : null}
          <SpendAtBrand merchantName={campaign.merchantName} listings={vouchers} locale={locale} />
        </>
      ) : null}
    </div>
  );
}
