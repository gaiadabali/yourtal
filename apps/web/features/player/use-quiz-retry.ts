"use client";

import { useCallback, useRef, useState } from "react";
import type {
  QuizRetryResult,
  QuizRetryStarted,
  QuizRetryStatus,
  QuizRetrySubmit,
} from "@yourtal/contracts/watch/quiz-retry";
import {
  getQuizRetryStatusAction,
  startQuizRetryAction,
  submitQuizRetryAction,
} from "./watch-player-actions";

export type QuizRetryStage =
  | { kind: "status" }
  | { kind: "starting" }
  | { kind: "attempt"; started: QuizRetryStarted }
  | { kind: "submitting"; started: QuizRetryStarted }
  | { kind: "result"; result: QuizRetryResult };

export type QuizRetryError = "start" | "submit" | null;

/**
 * The retry flow after a paid per-question session: status, open an attempt,
 * submit it once, show the score. The result carries the score and the
 * top-up only; there is nothing per-question to keep.
 */
export function useQuizRetry(sessionId: string, initial: QuizRetryStatus | null) {
  const [status, setStatus] = useState<QuizRetryStatus | null>(initial);
  const [stage, setStage] = useState<QuizRetryStage>({ kind: "status" });
  const [error, setError] = useState<QuizRetryError>(null);
  const submittedRef = useRef(false);

  const refresh = useCallback(async () => {
    const next = await getQuizRetryStatusAction(sessionId);
    if (next.ok) setStatus(next.data);
  }, [sessionId]);

  const begin = useCallback(async () => {
    setError(null);
    setStage({ kind: "starting" });
    const started = await startQuizRetryAction(sessionId);
    if (!started.ok) {
      setError("start");
      setStage({ kind: "status" });
      // The server may have refused for a reason the panel can now say.
      await refresh();
      return;
    }
    submittedRef.current = false;
    setStage({ kind: "attempt", started: started.data });
  }, [sessionId, refresh]);

  const submit = useCallback(
    async (started: QuizRetryStarted, body: QuizRetrySubmit) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setError(null);
      setStage({ kind: "submitting", started });
      const result = await submitQuizRetryAction(sessionId, started.attemptId, body);
      if (!result.ok) {
        // Not accepted: the viewer may send the same answers again.
        submittedRef.current = false;
        setError("submit");
        setStage({ kind: "attempt", started });
        return;
      }
      setStatus(result.data.status);
      setStage({ kind: "result", result: result.data });
    },
    [sessionId],
  );

  const done = useCallback(() => {
    setError(null);
    setStage({ kind: "status" });
  }, []);

  return { status, stage, error, begin, submit, refresh, done };
}
