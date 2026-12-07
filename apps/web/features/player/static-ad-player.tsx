"use client";

import { adFormatOf } from "@yourtal/contracts/campaign/ad-format";
import { Button } from "@yourtal/ui/button";
import { AccrualIndicator } from "./accrual-indicator";
import { AudioStage } from "./audio-stage";
import { CheckpointOverlay, CheckpointStage } from "./checkpoint-overlay";
import { EarnMoment, NotEarningMoment } from "./earn-moment";
import { ImageStage } from "./image-stage";
import { getFormatExtrasTranslator, getFormatPlayerTranslator } from "./player-format-i18n";
import { QuizRetrySection } from "./quiz-retry-section-lazy";
import { SpendAtBrand } from "./spend-at-brand";
import { StaticAdOverlays } from "./static-ad-overlays";
import { TermsCard } from "./terms-card";
import { UpNextCard } from "./up-next-card";
import { useWatchEarnSession } from "./use-watch-earn-session";
import type { VideoPlayerProps } from "./video-player";
import { useWatchTimeReminder } from "@/features/feed/use-watch-time-reminder";

/**
 * The watch page's player for an image or audio ad. It runs the same reward
 * session as the video player (`use-watch-earn-session.ts`): the content comes
 * first, then every question as the end quiz, then the claim. Only what counts
 * as "watched" differs: an image in view for its minimum time (then Continue),
 * an audio clip listened to its end.
 */
export function StaticAdPlayer({
  campaign,
  terms,
  locale,
  upNext = null,
  vouchers = [],
  isTeen = false,
}: VideoPlayerProps) {
  const format = adFormatOf(campaign);
  const t = getFormatPlayerTranslator(locale, format);
  const tx = getFormatExtrasTranslator(locale, format);
  const session = useWatchEarnSession(campaign.id);
  const { phase, questionTimedOut, videoRef, answer, finish, keepPlayed, watchAgain } = session;
  const watchTimeReminder = useWatchTimeReminder(isTeen);
  const isAudio = format === "audio";

  const hasSource = phase.kind === "watching" || phase.kind === "checkpoint";
  const notEarning =
    phase.kind === "refused" ||
    phase.kind === "not_earning" ||
    ((phase.kind === "watching" || phase.kind === "resume_prompt") && !phase.earning);
  const maxPoints = terms.rewardPoints + terms.accuracyBonusPoints;
  const coveredSeconds = hasSource ? phase.coveredSeconds : 0;
  const alreadyEarnedNotice =
    (phase.kind === "watching" || phase.kind === "resume_prompt") &&
    !phase.earning &&
    phase.nonEarningReason === "already_earned";
  const timedOutBonus =
    terms.scoringRule === "base_plus_accuracy_bonus" && terms.accuracyBonusPoints > 0;
  // The file's own URL (the API mirrors it into the session's manifest) once started; the poster before.
  const sourceUrl =
    hasSource || phase.kind === "resume_prompt"
      ? phase.manifestUrl
      : (campaign.mediaUrl ?? campaign.posterUrl);
  const overlays = (
    <StaticAdOverlays
      session={session}
      startLabel={tx(isAudio ? "staticAd.listenTo" : "staticAd.viewImage", {
        title: campaign.title,
      })}
      format={format}
      locale={locale}
    />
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
        {isAudio ? (
          <AudioStage
            mediaRef={videoRef}
            src={hasSource || phase.kind === "resume_prompt" ? phase.manifestUrl : null}
            title={campaign.title}
            coverUrl={campaign.posterUrl}
            transcript={campaign.transcript}
            controls={phase.kind === "watching"}
            onEnded={() => void finish()}
            onBeforeRetry={keepPlayed}
            locale={locale}
          >
            {overlays}
          </AudioStage>
        ) : (
          <ImageStage
            mediaRef={videoRef}
            src={sourceUrl}
            alt={campaign.altText ?? campaign.title}
            width={campaign.imageWidth ?? undefined}
            height={campaign.imageHeight ?? undefined}
            minViewSeconds={campaign.durationSeconds}
            watching={phase.kind === "watching"}
            onContinue={() => void finish()}
            onBeforeRetry={keepPlayed}
            locale={locale}
          >
            {overlays}
          </ImageStage>
        )}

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

      {phase.kind === "quiet_hours" ? (
        <p role="status" className="text-sm font-sans text-fg-muted">
          {t("quietHours.message")}
        </p>
      ) : null}

      {phase.kind === "watching" && phase.earning ? (
        <AccrualIndicator
          accruedPoints={
            phase.durationSeconds > 0 ? (coveredSeconds / phase.durationSeconds) * maxPoints : 0
          }
          totalPoints={maxPoints}
          isPlaying
          isBackgrounded={false}
          locale={locale}
          t={t}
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
          format={format}
          locale={locale}
        />
      ) : null}
      {phase.kind === "not_earning" ? (
        <NotEarningMoment
          reason={phase.reason}
          {...(phase.identityCheck === undefined ? {} : { identityCheck: phase.identityCheck })}
          locale={locale}
          t={t}
        />
      ) : null}

      {notEarning ? null : <TermsCard terms={terms} locale={locale} />}

      {phase.kind === "earned" || phase.kind === "not_earning" ? (
        <>
          {upNext !== null ? <UpNextCard campaign={upNext} locale={locale} /> : null}
          <SpendAtBrand merchantName={campaign.merchantName} listings={vouchers} locale={locale} />
        </>
      ) : null}
    </div>
  );
}
