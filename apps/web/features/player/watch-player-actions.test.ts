import { describe, expect, it, vi } from "vitest";
import type * as z from "zod";

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock("@/lib/api/api-fetch", () => ({ apiFetch: apiFetchMock }));

describe("watch-player-actions", () => {
  it("starts a session with a fresh idempotency key", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { startWatchSessionAction } = await import("./watch-player-actions");

    await startWatchSessionAction("campaign-1");

    const [path, , init] = apiFetchMock.mock.calls[0]!;
    expect(path).toBe("/api/watch/sessions");
    expect(init.method).toBe("POST");
    expect(init.body).toEqual({ campaignId: "campaign-1" });
    expect(typeof init.headers["idempotency-key"]).toBe("string");
  });

  it("parses the ad format on start and complete, and still parses a response without one", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { startWatchSessionAction, completeWatchSessionAction } =
      await import("./watch-player-actions");
    await startWatchSessionAction("campaign-1");
    const startSchema = apiFetchMock.mock.calls.at(-1)![1] as z.ZodType<{ format?: string }>;
    await completeWatchSessionAction("session-1");
    const completeSchema = apiFetchMock.mock.calls.at(-1)![1] as z.ZodType<{ format?: string }>;

    const started = {
      session: {
        id: crypto.randomUUID(),
        nonEarning: false,
        nonEarningReason: null,
        questionsAsked: 0,
      },
      durationSeconds: 8,
      alreadyEarned: false,
      manifestUrl: "https://cdn.example.com/ad.png",
      questionsExpected: 3,
      questionPlacement: "end_quiz",
      unknownFutureField: true,
    };
    expect(startSchema.parse({ ...started, format: "image" }).format).toBe("image");
    expect(startSchema.parse(started).format).toBeUndefined();
    expect(startSchema.safeParse({ ...started, format: "hologram" }).success).toBe(false);

    const completed = { completed: true, granted: true, pendingPoints: 5 };
    expect(completeSchema.parse({ ...completed, format: "short" }).format).toBe("short");
    expect(completeSchema.parse({ ...completed, format: "audio", extra: 1 }).format).toBe("audio");
    expect(completeSchema.parse(completed).format).toBeUndefined();
  });

  it("reports a progress span with fromSeconds/toSeconds/reportedAt", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { reportWatchProgressAction } = await import("./watch-player-actions");

    await reportWatchProgressAction("session-1", 10, 15);

    const [path, , init] = apiFetchMock.mock.calls[0]!;
    expect(path).toBe("/api/watch/sessions/session-1/progress");
    expect(init.body.fromSeconds).toBe(10);
    expect(init.body.toSeconds).toBe(15);
    expect(typeof init.body.reportedAt).toBe("string");
  });

  it("completes a session with a fresh idempotency key", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { completeWatchSessionAction } = await import("./watch-player-actions");

    await completeWatchSessionAction("session-1");

    const [path, , init] = apiFetchMock.mock.calls[0]!;
    expect(path).toBe("/api/watch/sessions/session-1/complete");
    expect(init.method).toBe("POST");
    expect(typeof init.headers["idempotency-key"]).toBe("string");
  });

  it("presents a checkpoint by session and index, with no body", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { presentCheckpointAction } = await import("./watch-player-actions");

    await presentCheckpointAction("session-1", 0);

    const [path, , init] = apiFetchMock.mock.calls[0]!;
    expect(path).toBe("/api/watch/sessions/session-1/checkpoints/0");
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
  });

  it("answers a checkpoint with the token and a selected option", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { answerCheckpointAction } = await import("./watch-player-actions");

    await answerCheckpointAction("session-1", 0, "tok123", "option-a");

    const [path, , init] = apiFetchMock.mock.calls[0]!;
    expect(path).toBe("/api/watch/sessions/session-1/checkpoints/0/answer");
    expect(init.body).toEqual({ token: "tok123", selectedOptionId: "option-a" });
  });

  it("answers a checkpoint with no selection on timeout — never omits the token", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { answerCheckpointAction } = await import("./watch-player-actions");

    await answerCheckpointAction("session-1", 0, "tok123", null);

    const [, , init] = apiFetchMock.mock.calls[0]!;
    expect(init.body).toEqual({ token: "tok123" });
  });

  it("sends answeredBool for a true/false answer", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { answerCheckpointAction } = await import("./watch-player-actions");

    await answerCheckpointAction("session-1", 0, "tok123", null, false);

    const [, , init] = apiFetchMock.mock.calls[0]!;
    expect(init.body).toEqual({ token: "tok123", answeredBool: false });
  });

  it("reads the retry status and opens a retry without a body", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { getQuizRetryStatusAction, startQuizRetryAction } =
      await import("./watch-player-actions");

    apiFetchMock.mockClear();
    await getQuizRetryStatusAction("s-1");
    expect(apiFetchMock.mock.calls[0]![0]).toBe("/api/watch/sessions/s-1/retries");
    expect(apiFetchMock.mock.calls[0]![2]).toBeUndefined();

    apiFetchMock.mockClear();
    await startQuizRetryAction("s-1");
    const [path, , init] = apiFetchMock.mock.calls[0]!;
    expect(path).toBe("/api/watch/sessions/s-1/retries");
    expect(init).toEqual({ method: "POST" });
  });

  it("submits a retry once, with its own idempotency key", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, data: {} });
    const { submitQuizRetryAction } = await import("./watch-player-actions");
    const body = { answers: [{ questionId: "q-1", answeredBool: true }] };

    apiFetchMock.mockClear();
    await submitQuizRetryAction("s-1", "a-1", body);
    await submitQuizRetryAction("s-1", "a-1", body);

    const [path, , init] = apiFetchMock.mock.calls[0]!;
    expect(path).toBe("/api/watch/sessions/s-1/retries/a-1/submit");
    expect(init.method).toBe("POST");
    expect(init.body).toEqual(body);
    expect(apiFetchMock.mock.calls[1]![2].headers["idempotency-key"]).not.toBe(
      init.headers["idempotency-key"],
    );
  });
});
