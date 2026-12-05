import { describe, expect, it } from "vitest";
import type { CampaignDraft } from "./campaign-draft";
import { completeQuestionBank as bankOf } from "./campaign-draft-fixtures";
import { liveApiDraft, liveDraft } from "./campaign-draft-live-fixtures";
import {
  submitGapsFromRefusal,
  submitReadiness,
  submitRefusalText,
} from "./campaign-submit-readiness";

/** A 20-second video, processed, with a saved per-question reward asking 5 questions and a bank of 15. */
function readyDraft(overrides: Partial<CampaignDraft> = {}): CampaignDraft {
  return {
    ...liveDraft({
      title: "Two for one",
      synopsis: "Two coffees for one, all week.",
      durationSeconds: 20,
      hlsUrl: "https://media.test/index.m3u8",
      rewardPoints: 2,
      questionCount: 5,
      scoringRule: "per_question",
      rewardConfig: {
        allocationId: "alloc-1",
        rewardPointsPerCompletion: 2,
        accuracyBonusPoints: 0,
        maxPointsForCampaign: 100,
        dailyCapPoints: null,
      },
    }),
    questionBank: bankOf(15),
    ...overrides,
  };
}

describe("submitReadiness (B6, B7: say what is missing before asking)", () => {
  it("is ready when title, synopsis, video, reward and budget are in and a bank of 3x the question count are in", () => {
    expect(submitReadiness(readyDraft()).gaps).toEqual([]);
  });

  it("lists everything a brand new draft lacks, each once", () => {
    const fresh = liveDraft();
    expect(submitReadiness(fresh)).toEqual({
      gaps: ["synopsis", "videoMissing", "reward", "questions"],
      // A fresh draft asks the default 5 questions, so 15 are needed (3x).
      questionsNeeded: 15,
      questionsHave: 0,
    });
  });

  it("says the video is still processing, not missing, while it uploads or processes", () => {
    for (const status of ["uploading", "processing"] as const) {
      const draft = readyDraft({ video: { fileName: "a.mp4", status, progressPercent: 100 } });
      expect(submitReadiness(draft).gaps).toEqual(["videoProcessing"]);
    }
  });

  it("asks for a saved reward when changes are only on screen", () => {
    expect(submitReadiness(readyDraft({ rewardPoints: 5 })).gaps).toEqual(["rewardUnsaved"]);
    expect(submitReadiness(readyDraft({ allocationId: "alloc-2" })).gaps).toEqual([
      "rewardUnsaved",
    ]);
  });

  it("asks for a budget that covers one viewer's reward", () => {
    const draft = readyDraft({
      savedReward: {
        rewardPoints: 2,
        accuracyBonusPoints: 0,
        allocationId: "alloc-1",
        totalBudgetPoints: 0,
        dailyCapPoints: null,
        questionCount: 5,
      },
      budget: { totalBudgetPoints: 0, dailyCapPoints: null },
    });
    expect(submitReadiness(draft).gaps).toEqual(["budget"]);
  });

  it("counts the bank at 3x the author's question count, a short video included", () => {
    const three = readyDraft({ questionCount: 3, questionBank: bankOf(8) });
    expect(submitReadiness(three)).toMatchObject({
      gaps: ["rewardUnsaved", "questions"],
      questionsNeeded: 9,
      questionsHave: 8,
    });
    expect(submitReadiness(readyDraft({ questionBank: bankOf(14) })).gaps).toEqual(["questions"]);
    expect(submitReadiness(readyDraft({ questionCount: 10 })).questionsNeeded).toBe(30);
  });

  it("asks a grandfathered draft to re-save its reward before it can go to review", () => {
    const old = readyDraft({
      savedReward: {
        rewardPoints: 2,
        accuracyBonusPoints: 0,
        allocationId: "alloc-1",
        totalBudgetPoints: 100,
        dailyCapPoints: null,
        questionCount: null,
      },
    });
    expect(submitReadiness(old).gaps).toEqual(["rewardUnsaved"]);
  });
});

describe("submitGapsFromRefusal", () => {
  it("reads the API's own list, so a gap the screen missed is still named", () => {
    expect(
      submitGapsFromRefusal({
        code: "campaign_not_ready",
        details: {
          missing: ["video", "questions", "unknown"],
          questionsNeeded: 3,
          questionsHave: 1,
        },
      }),
    ).toEqual({ gaps: ["videoMissing", "questions"], questionsNeeded: 3, questionsHave: 1 });
  });

  it("is null for any other refusal", () => {
    expect(submitGapsFromRefusal({ code: "creative_blocked" })).toBeNull();
    expect(submitGapsFromRefusal({ code: "campaign_not_ready" })).toBeNull();
  });

  it("keeps the fixtures honest: a fresh API draft really has a placeholder minute", () => {
    expect(liveApiDraft().durationSeconds).toBe(60);
  });
});

describe("submitRefusalText", () => {
  const t = (key: string) => key;
  it("words each known refusal from the catalogue", () => {
    expect(submitRefusalText({ code: "illegal_transition" }, t)).toBe(
      "campaignBuilder.submit.refusal.illegalTransition",
    );
    expect(submitRefusalText({ code: "creative_blocked" }, t)).toBe(
      "campaignBuilder.submit.refusal.creativeBlocked",
    );
  });
  it("falls back to a generic line for any other code, never the server's message", () => {
    expect(submitRefusalText({ code: "something_new" }, t)).toBe(
      "campaignBuilder.submit.refusal.generic",
    );
    expect(submitRefusalText({}, t)).toBe("campaignBuilder.submit.refusal.generic");
  });
});
