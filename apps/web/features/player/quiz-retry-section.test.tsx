import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type {
  QuizRetryResult,
  QuizRetryStarted,
  QuizRetryStatus,
} from "@yourtal/contracts/watch/quiz-retry";

const { start, submit, status } = vi.hoisted(() => ({
  start: vi.fn(),
  submit: vi.fn(),
  status: vi.fn(),
}));
vi.mock("./watch-player-actions", () => ({
  startQuizRetryAction: start,
  submitQuizRetryAction: submit,
  getQuizRetryStatusAction: status,
}));

import { QuizRetrySection } from "./quiz-retry-section";

const SESSION = "11111111-1111-4111-8111-111111111111";
const ATTEMPT = "22222222-2222-4222-8222-222222222222";

function retryStatus(overrides: Partial<QuizRetryStatus> = {}): QuizRetryStatus {
  return {
    sessionId: SESSION,
    questionCount: 3,
    firstCorrect: 1,
    bestCorrect: 1,
    earnedPoints: 33,
    maxPoints: 100,
    retriesTaken: 0,
    windowEndsAt: null,
    eligibility: { kind: "allowed" },
    ...overrides,
  };
}

const started: QuizRetryStarted = {
  attemptId: ATTEMPT,
  attemptNo: 2,
  expiresAt: "2026-12-05T10:00:00.000Z",
  answerTimerMs: 30_000,
  questions: [1, 2, 3].map((n) => ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    campaignId: "33333333-3333-4333-8333-333333333333",
    prompt: `Question ${n}?`,
    timerSeconds: 30,
    type: "true_false" as const,
  })),
};

function result(overrides: Partial<QuizRetryResult> = {}): QuizRetryResult {
  return {
    attemptNo: 2,
    asked: 3,
    correct: 3,
    bestCorrect: 3,
    toppedUpPoints: 67,
    topUpRefusal: null,
    unlockAt: null,
    status: retryStatus({
      bestCorrect: 3,
      retriesTaken: 1,
      eligibility: { kind: "already_perfect" },
    }),
    ...overrides,
  };
}

function renderSection(retry: QuizRetryStatus | null, onWatchAgain = vi.fn()) {
  render(
    <QuizRetrySection
      sessionId={SESSION}
      firstAttempt={{ asked: 3, correct: 1 }}
      points={33}
      retry={retry}
      onWatchAgain={onWatchAgain}
      locale="en-AU"
    />,
  );
  return onWatchAgain;
}

async function answerAll() {
  for (let n = 1; n <= 3; n += 1) {
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "True" }));
      await Promise.resolve();
    });
  }
}

beforeEach(() => {
  start.mockResolvedValue({ ok: true, data: started });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("QuizRetrySection", () => {
  it("shows the first score with the points it earned, and offers another try", () => {
    renderSection(retryStatus());
    expect(screen.getByText("1 of 3 right, 33 points")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try the questions again" })).toBeEnabled();
  });

  it("runs a retry, sends every answer once, and shows only the score and the top-up", async () => {
    submit.mockResolvedValue({ ok: true, data: result() });
    renderSection(retryStatus());

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try the questions again" }));
      await Promise.resolve();
    });
    expect(screen.getByText("Question 1 of 3")).toBeInTheDocument();
    await answerAll();

    expect(submit).toHaveBeenCalledTimes(1);
    const [session, attempt, body] = submit.mock.calls[0] as [
      string,
      string,
      { answers: unknown[] },
    ];
    expect([session, attempt]).toEqual([SESSION, ATTEMPT]);
    expect(body.answers).toHaveLength(3);
    expect(screen.getByText("3 of 3 right")).toBeInTheDocument();
    expect(screen.getByText("+67 points added to your points")).toBeInTheDocument();
    // Never which answers were right.
    expect(screen.queryByText(/correct|wrong|incorrect/i)).toBeNull();
  });

  it("says +0 pts when a lower score adds nothing, and keeps the best score", async () => {
    submit.mockResolvedValue({
      ok: true,
      data: result({
        correct: 0,
        bestCorrect: 1,
        toppedUpPoints: 0,
        status: retryStatus({ retriesTaken: 1 }),
      }),
    });
    renderSection(retryStatus());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try the questions again" }));
      await Promise.resolve();
    });
    await answerAll();
    expect(screen.getByText("0 of 3 right")).toBeInTheDocument();
    expect(
      screen.getByText(/\+0 points this time\. Your best score is still 1 of 3\./),
    ).toBeInTheDocument();
  });

  it("says a higher score could not be added when the top-up was refused", async () => {
    submit.mockResolvedValue({
      ok: true,
      data: result({ toppedUpPoints: 0, topUpRefusal: "budget" }),
    });
    renderSection(retryStatus());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try the questions again" }));
      await Promise.resolve();
    });
    await answerAll();
    expect(screen.getByText("Your higher score couldn't be added this time.")).toBeInTheDocument();
    expect(screen.queryByText("budget")).toBeNull();
  });

  it("lets the viewer send again when the submit did not go through", async () => {
    submit.mockResolvedValueOnce({
      ok: false,
      error: { kind: "network", message: "down" },
    });
    submit.mockResolvedValueOnce({ ok: true, data: result() });
    renderSection(retryStatus());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try the questions again" }));
      await Promise.resolve();
    });
    await answerAll();
    expect(screen.getByText("Your answers didn't go through. Try again.")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send my answers" }));
      await Promise.resolve();
    });
    expect(submit).toHaveBeenCalledTimes(2);
    expect(screen.getByText("3 of 3 right")).toBeInTheDocument();
  });

  it("counts the cool-down down and asks for the status again when it ends", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T10:00:00.000Z"));
    status.mockResolvedValue({ ok: true, data: retryStatus() });
    renderSection(
      retryStatus({ eligibility: { kind: "cooling_down", retryAt: "2026-12-05T10:00:30.000Z" } }),
    );
    expect(screen.getByText("You can try again in 0:30")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try the questions again" })).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(status).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Try the questions again" })).toBeEnabled();
  });

  it("offers to watch again when a fresh watch is needed", () => {
    const onWatchAgain = renderSection(retryStatus({ eligibility: { kind: "rewatch_required" } }));
    expect(screen.getByText("Watch the video again to unlock more tries.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try the questions again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Watch again" }));
    expect(onWatchAgain).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["daily_cap", "You've used all of today's tries. Come back tomorrow."],
    ["window_closed", "The time to try again has ended."],
    ["already_perfect", "Full marks. You've earned the whole reward."],
    ["disabled", "Trying again isn't available for this video."],
  ] as const)("explains %s and offers no try", (kind, message) => {
    renderSection(retryStatus({ eligibility: { kind } }));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try the questions again" })).toBeNull();
  });

  it("shows only the score when the API sent no retry status", () => {
    renderSection(null);
    expect(screen.getByText("1 of 3 right, 33 points")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("speaks Indonesian", () => {
    render(
      <QuizRetrySection
        sessionId={SESSION}
        firstAttempt={{ asked: 3, correct: 1 }}
        points={33}
        retry={retryStatus()}
        onWatchAgain={() => undefined}
        locale="id-ID"
      />,
    );
    expect(screen.getByRole("button", { name: "Coba jawab lagi" })).toBeInTheDocument();
    expect(screen.getByText(/^1 dari 3 benar, /)).toBeInTheDocument();
  });
});
