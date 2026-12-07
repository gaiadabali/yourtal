"use client";

import { useRef, useState } from "react";
import { Button } from "@yourtal/ui/button";
import type { QuizRetryStarted, QuizRetrySubmit } from "@yourtal/contracts/watch/quiz-retry";
import { CheckpointOverlay, CheckpointStage, PLAYER_BOX_CLASS } from "./checkpoint-overlay";
import { LANDSCAPE_BOX_STYLE } from "./video-box";
import { getPlayerExtrasTranslator } from "./player-extras-i18n";
import type { SupportedLocale } from "./player-i18n";

export interface QuizRetryAttemptProps {
  started: QuizRetryStarted;
  submitting: boolean;
  /** "submit" when the last send did not go through; the same answers go again. */
  error: "start" | "submit" | null;
  onSubmit: (body: QuizRetrySubmit) => void;
  locale: SupportedLocale;
}

type Answer = QuizRetrySubmit["answers"][number];

/**
 * One retry, a question at a time with the player's own question view. It
 * says nothing about whether an answer was right: the viewer sees the score
 * once, after the whole attempt is sent.
 */
export function QuizRetryAttempt({
  started,
  submitting,
  error,
  onSubmit,
  locale,
}: QuizRetryAttemptProps) {
  const t = getPlayerExtrasTranslator(locale);
  const [index, setIndex] = useState(0);
  const answersRef = useRef<Answer[]>([]);
  const [complete, setComplete] = useState(false);
  const question = started.questions[index];

  function onAnswer(selectedOptionId: string | null, _timedOut: boolean, answeredBool?: boolean) {
    if (question === undefined) return;
    answersRef.current = [
      ...answersRef.current,
      {
        questionId: question.id,
        ...(selectedOptionId === null ? {} : { selectedOptionId }),
        ...(answeredBool === undefined ? {} : { answeredBool }),
      },
    ];
    if (index + 1 < started.questions.length) {
      setIndex(index + 1);
      return;
    }
    setComplete(true);
    onSubmit({ answers: answersRef.current });
  }

  if (complete) {
    return (
      <div className="flex flex-col gap-2" role="status">
        {error === "submit" ? (
          <p className="text-sm font-sans text-fg-muted">{t("quizRetry.submitFailed")}</p>
        ) : null}
        <Button
          type="button"
          size="sm"
          className="self-start"
          disabled={submitting}
          onClick={() => onSubmit({ answers: answersRef.current })}
        >
          {submitting ? t("quizRetry.starting") : t("quizRetry.submit")}
        </Button>
      </div>
    );
  }
  if (question === undefined) return null;

  return (
    <CheckpointStage>
      <div className={PLAYER_BOX_CLASS} style={LANDSCAPE_BOX_STYLE} aria-hidden="true" />
      <CheckpointOverlay
        key={question.id}
        question={question}
        questionNumber={index + 1}
        totalQuestions={started.questions.length}
        answerTimerMs={started.answerTimerMs}
        onAnswer={onAnswer}
        locale={locale}
      />
    </CheckpointStage>
  );
}
