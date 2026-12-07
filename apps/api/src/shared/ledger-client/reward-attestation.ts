import { createHmac } from "node:crypto";
import type {
  RewardAttestation,
  TopUpAttestation,
} from "@yourtal/contracts/ledger-internal/rewards";

/**
 * TASKS.md 4.4.c: apps/api's signature on one completed reward session. The
 * ledger pays a campaign reward only on a completion it verifies
 * (`services/ledger/internal/attest`), and computes the points from the terms
 * version named here. The canonical string must match the Go side exactly:
 * versioned, newline-joined, and the completion time in whole-second RFC3339.
 */
export interface RewardCompletion {
  readonly sessionId: string;
  readonly userId: string;
  readonly campaignId: string;
  readonly termsVersion: number;
  readonly completedAt: Date;
  readonly asked: number;
  readonly correct: number;
  /** The profile-level uplift frozen on the session; 0 (or absent) signs the original v1 string. */
  readonly upliftBps?: number;
}

/** `2026-09-26T10:00:00Z`: the form Go's time.RFC3339 prints for a UTC instant. */
export function attestationTime(at: Date): string {
  return at.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function signRewardAttestation(
  secret: string,
  completion: RewardCompletion,
): RewardAttestation {
  const completedAt = attestationTime(completion.completedAt);
  const upliftBps = completion.upliftBps ?? 0;
  const fields = [
    upliftBps > 0 ? "v3-uplift" : "v1",
    completion.sessionId,
    completion.userId,
    completion.campaignId,
    String(completion.termsVersion),
    completedAt,
    String(completion.asked),
    String(completion.correct),
  ];
  if (upliftBps > 0) fields.push(String(upliftBps));
  const canonical = fields.join("\n");
  return {
    sessionId: completion.sessionId,
    termsVersion: completion.termsVersion,
    completedAt,
    asked: completion.asked,
    correct: completion.correct,
    ...(upliftBps > 0 ? { upliftBps } : {}),
    signature: createHmac("sha256", secret).update(canonical).digest("hex"),
  };
}

/** One scored retry, as services/ledger's `attest.Attempt` reads it. */
export interface TopUpAttempt {
  readonly attemptId: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly campaignId: string;
  readonly termsVersion: number;
  readonly submittedAt: Date;
  readonly asked: number;
  readonly correct: number;
}

/**
 * apps/api's signature on one scored retry (owner decision 2026-12-04). The
 * same key as a completion, but its own `v2-topup` prefix, so neither can be
 * replayed as the other (`services/ledger/internal/attest/topup.go`).
 */
export function signTopUpAttestation(secret: string, attempt: TopUpAttempt): TopUpAttestation {
  const submittedAt = attestationTime(attempt.submittedAt);
  const canonical = [
    "v2-topup",
    attempt.attemptId,
    attempt.sessionId,
    attempt.userId,
    attempt.campaignId,
    String(attempt.termsVersion),
    submittedAt,
    String(attempt.asked),
    String(attempt.correct),
  ].join("\n");
  return {
    attemptId: attempt.attemptId,
    sessionId: attempt.sessionId,
    termsVersion: attempt.termsVersion,
    submittedAt,
    asked: attempt.asked,
    correct: attempt.correct,
    signature: createHmac("sha256", secret).update(canonical).digest("hex"),
  };
}
