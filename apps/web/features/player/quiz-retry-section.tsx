"use client";

import { Button } from "@yourtal/ui/button";
import { asDisplayPoints, formatPointsIn } from "@yourtal/contracts/money/format";
import type { QuizRetryStatus } from "@yourtal/contracts/watch/quiz-retry";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import { getFormatExtrasTranslator } from "./player-format-i18n";
import type { SupportedLocale } from "./player-i18n";
import { QuizRetryAttempt } from "./quiz-retry-attempt";
import { QuizRetryCooldown } from "./quiz-retry-cooldown";
import { useQuizRetry } from "./use-quiz-retry";

export interface QuizRetrySectionProps {
  sessionId: string;
  /** The first attempt's score. */
  firstAttempt: { asked: number; correct: number };
  /** What the completion paid. */
  points: number;
  retry: QuizRetryStatus | null;
  /** Plays the video again, for when retries ask for a fresh watch. */
  onWatchAgain: () => void;
  /** What the viewer watched, so the copy says "listen" or "view" rather than "video". */
  format?: AdFormat;
  locale: SupportedLocale;
}

/** Messages for the reasons a viewer cannot try again; the rest have an action. */
const BLOCKED_KEY: Record<string, string> = {
  disabled: "disabled",
  already_perfect: "alreadyPerfect",
  campaign_not_live: "campaignNotLive",
  window_closed: "windowClosed",
  daily_cap: "dailyCap",
};

/**
 * After a per-question completion: the score, then what can be done about
 * missed answers. A retry shows the score only, never which answers were right.
 */
export function QuizRetrySection({
  sessionId,
  firstAttempt,
  points,
  retry,
  onWatchAgain,
  format = "video",
  locale,
}: QuizRetrySectionProps) {
  const t = getFormatExtrasTranslator(locale, format);
  const flow = useQuizRetry(sessionId, retry);
  const { status, stage } = flow;
  const pts = (value: number) => formatPointsIn(locale, asDisplayPoints(value));
  const earned = status?.earnedPoints ?? points;

  if (stage.kind === "attempt" || stage.kind === "submitting") {
    return (
      <QuizRetryAttempt
        started={stage.started}
        submitting={stage.kind === "submitting"}
        error={flow.error}
        onSubmit={(body) => void flow.submit(stage.started, body)}
        locale={locale}
      />
    );
  }

  if (stage.kind === "result") {
    const { result } = stage;
    return (
      <div
        role="status"
        className="flex flex-col gap-2 rounded-lg border border-border bg-surface-raised p-4"
      >
        <p className="text-sm font-sans font-semibold text-fg">
          {t("quizRetry.result.score", { correct: result.correct, asked: result.asked })}
        </p>
        <p className="text-sm font-sans text-fg-muted">
          {result.toppedUpPoints > 0
            ? t("quizRetry.result.topUp", { points: `+${pts(result.toppedUpPoints)}` })
            : t("quizRetry.result.noTopUp", {
                points: `+${pts(0)}`,
                best: result.bestCorrect,
                asked: result.asked,
              })}
        </p>
        {result.topUpRefusal === null ? null : (
          <p className="text-sm font-sans text-fg-muted">{t("quizRetry.result.refused")}</p>
        )}
        <Button type="button" size="sm" className="self-start" onClick={flow.done}>
          {t("quizRetry.result.done")}
        </Button>
      </div>
    );
  }

  const eligibility = status?.eligibility;
  const kind = eligibility?.kind;
  const canTry = kind === "allowed" || kind === "attempt_open";
  const blockedKey = kind === undefined ? undefined : BLOCKED_KEY[kind];
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-raised p-4">
      <p role="status" className="text-sm font-sans font-semibold text-fg">
        {t("quizRetry.score", {
          correct: firstAttempt.correct,
          asked: firstAttempt.asked,
          points: pts(earned),
        })}
      </p>
      {status !== null && status.retriesTaken > 0 ? (
        <p className="text-sm font-sans text-fg-muted">
          {t("quizRetry.best", { correct: status.bestCorrect, asked: status.questionCount })}
        </p>
      ) : null}
      {status !== null && status.earnedPoints < status.maxPoints ? (
        <p className="text-sm font-sans text-fg-muted">
          {t("quizRetry.earnedSoFar", {
            earned: pts(status.earnedPoints),
            max: pts(status.maxPoints),
          })}
        </p>
      ) : null}
      {blockedKey === undefined ? null : (
        <p className="text-sm font-sans text-fg-muted">{t(`quizRetry.${blockedKey}`)}</p>
      )}
      {kind === "attempt_open" ? (
        <p className="text-sm font-sans text-fg-muted">{t("quizRetry.attemptOpen")}</p>
      ) : null}
      {eligibility?.kind === "cooling_down" ? (
        <QuizRetryCooldown
          retryAt={eligibility.retryAt}
          onElapsed={() => void flow.refresh()}
          locale={locale}
        />
      ) : null}
      {kind === "rewatch_required" ? (
        <>
          <p className="text-sm font-sans text-fg-muted">{t("quizRetry.rewatch")}</p>
          <Button type="button" size="sm" className="self-start" onClick={onWatchAgain}>
            {t("quizRetry.watchAgain")}
          </Button>
        </>
      ) : null}
      {flow.error === "start" ? (
        <p role="alert" className="text-sm font-sans text-fg-muted">
          {t("quizRetry.startFailed")}
        </p>
      ) : null}
      {canTry ? (
        <Button
          type="button"
          size="sm"
          className="self-start"
          disabled={stage.kind === "starting"}
          onClick={() => void flow.begin()}
        >
          {stage.kind === "starting"
            ? t("quizRetry.starting")
            : t(kind === "attempt_open" ? "quizRetry.continueTry" : "quizRetry.tryAgain")}
        </Button>
      ) : null}
    </div>
  );
}
