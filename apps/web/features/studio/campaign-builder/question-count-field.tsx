"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@yourtal/ui/input";
import {
  MAX_QUESTIONS,
  MIN_QUESTIONS,
  perAnswerShare,
  requiredBankSizeForCount,
} from "@/features/player/question-schedule";
import type { CampaignDraft } from "./campaign-draft";
import { draftHasEndQuiz } from "./campaign-draft";

export interface QuestionCountFieldProps {
  draft: CampaignDraft;
  onChange: (questionCount: number) => void;
  disabled?: boolean | undefined;
}

/**
 * The questions-per-viewer picker (3 to 10, default 5), with what it means: the
 * bank it needs, what each right answer earns, and where the questions appear.
 * The text is held locally so a half-typed number is not snapped to the range
 * mid-keystroke; only a number in range reaches the draft, and blur settles it.
 */
export function QuestionCountField({ draft, onChange, disabled }: QuestionCountFieldProps) {
  const t = useTranslations("studio");
  const id = useId();
  const [text, setText] = useState(String(draft.questionCount));

  function commit(raw: string) {
    setText(raw);
    const value = Number(raw);
    if (
      raw.trim() !== "" &&
      Number.isInteger(value) &&
      value >= MIN_QUESTIONS &&
      value <= MAX_QUESTIONS
    ) {
      onChange(value);
    }
  }

  function settle() {
    const value = Math.round(Number(text));
    const clamped = Number.isFinite(value)
      ? Math.min(MAX_QUESTIONS, Math.max(MIN_QUESTIONS, value))
      : draft.questionCount;
    setText(String(clamped));
    onChange(clamped);
  }

  return (
    <div className="flex flex-col gap-1">
      <Input
        id={id}
        label={t("questionCount.label")}
        type="number"
        min={MIN_QUESTIONS}
        max={MAX_QUESTIONS}
        disabled={disabled}
        value={text}
        onChange={(event) => commit(event.target.value)}
        onBlur={settle}
      />
      <p className="text-xs font-sans text-fg-muted">
        {t("questionCount.help", { bank: requiredBankSizeForCount(draft.questionCount) })}
      </p>
      <p className="text-xs font-sans text-fg-muted">
        {draft.rewardPoints > 0
          ? t("questionCount.perAnswer", {
              points: perAnswerShare(draft.rewardPoints, draft.questionCount),
            })
          : t("questionCount.perAnswerPending")}
      </p>
      <p className="text-xs font-sans text-fg-muted">
        {draftHasEndQuiz(draft) ? t("questionCount.endQuizNote") : t("questionCount.inContentNote")}{" "}
        {t("questionCount.retryNote")}
      </p>
    </div>
  );
}
