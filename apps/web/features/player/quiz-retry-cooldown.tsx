"use client";

import { useEffect, useRef, useState } from "react";
import { getPlayerExtrasTranslator } from "./player-extras-i18n";
import type { SupportedLocale } from "./player-i18n";

/** m:ss for a number of seconds. */
export function formatCountdown(totalSeconds: number): string {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export interface QuizRetryCooldownProps {
  /** ISO time the next try opens. */
  retryAt: string;
  /** Called once, when the wait is over. */
  onElapsed: () => void;
  locale: SupportedLocale;
}

/** The wait between tries, counting down to the second. */
export function QuizRetryCooldown({ retryAt, onElapsed, locale }: QuizRetryCooldownProps) {
  const t = getPlayerExtrasTranslator(locale);
  const target = new Date(retryAt).getTime();
  const [remaining, setRemaining] = useState(() => (target - Date.now()) / 1000);
  const firedRef = useRef(false);
  const elapsedRef = useRef(onElapsed);
  elapsedRef.current = onElapsed;

  useEffect(() => {
    firedRef.current = false;
    const tick = () => {
      const left = (target - Date.now()) / 1000;
      setRemaining(left);
      if (left <= 0 && !firedRef.current) {
        firedRef.current = true;
        elapsedRef.current();
      }
    };
    tick();
    const id = window.setInterval(tick, 1_000);
    return () => window.clearInterval(id);
  }, [target]);

  return (
    <p role="timer" aria-live="off" className="text-sm font-sans text-fg-muted">
      {remaining > 0
        ? t("quizRetry.cooldown", { time: formatCountdown(remaining) })
        : t("quizRetry.cooldownReady")}
    </p>
  );
}
