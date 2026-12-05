import { describe, expect, it } from "vitest";
import type { Question } from "@yourtal/contracts/question";
import type { CampaignDraft } from "../persistence/campaign-draft.repository";
import type { BankQuestionRecord } from "../persistence/question-bank.repository";
import { campaignReadiness, describeReadiness, usableQuestionCount } from "./campaign-readiness";

/** A draft that has everything review needs: a per-question reward asking 3 questions (bank of 9 needed). */
const READY: CampaignDraft = {
  id: "campaign-1",
  businessId: "business-1",
  region: "AU",
  kind: "long_form",
  adFormat: "video",
  mediaUrl: null,
  altText: null,
  transcript: null,
  imageWidth: null,
  imageHeight: null,
  title: "Two for one",
  synopsis: "Two coffees for one, all week.",
  durationSeconds: 20,
  contentCategory: "food-and-drink",
  audience: "all_ages",
  lifecycleState: "draft",
  rejectionReason: null,
  startsAt: new Date().toISOString(),
  endsAt: new Date(Date.now() + 86_400_000).toISOString(),
  openViewing: false,
  teaserStartSeconds: 0,
  posterFrameSeconds: null,
  declaredInterests: [],
  chapters: [],
  captionsUrl: null,
  posterUrl: "https://media.test/poster.jpg",
  teaserUrl: "https://media.test/teaser.mp4",
  hlsUrl: "https://media.test/index.m3u8",
  rewardPoints: 2,
  questionCount: 3,
  scoringRule: "per_question",
  publishedAt: null,
  targetDistricts: [],
  rewardConfig: {
    allocationId: "alloc-1",
    rewardPointsPerCompletion: 2,
    accuracyBonusPoints: 0,
    maxPointsForCampaign: 100,
    dailyCapPoints: null,
  },
};

const BANK_OF_NINE = Array.from({ length: 9 }, () => question());

function question(overrides: Partial<BankQuestionRecord> = {}): BankQuestionRecord {
  return {
    question: { id: "q" } as unknown as Question,
    status: "draft",
    piiScreen: "clear",
    timesAsked: 0,
    timesCorrect: 0,
    retiredReason: null,
    ...overrides,
  };
}

describe("campaignReadiness (B6, B7: what review needs)", () => {
  it("has no gaps for a complete draft with a bank of 3x its question count", () => {
    expect(campaignReadiness(READY, BANK_OF_NINE).gaps).toEqual([]);
  });

  it("scales the bank with the author's question count", () => {
    const seven = { ...READY, questionCount: 7 };
    expect(campaignReadiness(seven, BANK_OF_NINE)).toMatchObject({
      gaps: ["questions"],
      questionsNeeded: 21,
      questionsHave: 9,
    });
  });

  it("asks a grandfathered draft to re-save its reward", () => {
    const old = { ...READY, scoringRule: "base_plus_accuracy_bonus" as const, questionCount: 1 };
    expect(campaignReadiness(old, BANK_OF_NINE).gaps).toEqual(["reward"]);
    const few = { ...READY, questionCount: 2 };
    expect(campaignReadiness(few, BANK_OF_NINE).gaps).toEqual(["reward"]);
  });

  it("names every gap of a fresh draft, once each", () => {
    const fresh: CampaignDraft = {
      ...READY,
      synopsis: "",
      durationSeconds: 60,
      posterUrl: null,
      teaserUrl: null,
      hlsUrl: null,
      rewardPoints: null,
      rewardConfig: null,
      questionCount: null,
      scoringRule: null,
    };
    expect(campaignReadiness(fresh, [])).toEqual({
      gaps: ["synopsis", "video", "reward", "questions"],
      // Still on the old rule: a minute asks one question, and the bank must be 3x that.
      questionsNeeded: 3,
      questionsHave: 0,
    });
  });

  it("calls the video missing until all three renders exist", () => {
    expect(campaignReadiness({ ...READY, hlsUrl: null }, BANK_OF_NINE).gaps).toEqual(["video"]);
    expect(campaignReadiness({ ...READY, posterUrl: null }, BANK_OF_NINE).gaps).toEqual(["video"]);
  });

  it("treats a blank title or a whitespace-only synopsis as missing", () => {
    expect(
      campaignReadiness({ ...READY, title: "  ", synopsis: " \n" }, BANK_OF_NINE).gaps,
    ).toEqual(["title", "synopsis"]);
  });

  it("asks for a budget that pays one viewer, when the saved one cannot", () => {
    const short: CampaignDraft = {
      ...READY,
      rewardConfig: { ...READY.rewardConfig!, maxPointsForCampaign: 1 },
    };
    expect(campaignReadiness(short, BANK_OF_NINE).gaps).toEqual(["budget"]);
  });

  it("flags an old-rule mirror to re-save its reward, and counts its bank at the video's length", () => {
    const ninety = {
      ...READY,
      durationSeconds: 90,
      scoringRule: "base_only" as const,
      questionCount: 1,
    };
    expect(campaignReadiness(ninety, [question(), question()])).toMatchObject({
      gaps: ["reward", "questions"],
      questionsNeeded: 3,
      questionsHave: 2,
    });
    expect(campaignReadiness(ninety, [question(), question(), question()]).gaps).toEqual([
      "reward",
    ]);
  });

  it("does not count a retired question, or one the PII screen refused", () => {
    const bank = [question(), question({ status: "retired" }), question({ piiScreen: "rejected" })];
    expect(usableQuestionCount(bank)).toBe(1);
  });
});

describe("describeReadiness", () => {
  it("says it in plain English, with the question counts", () => {
    const readiness = campaignReadiness(
      { ...READY, hlsUrl: null, rewardConfig: null, rewardPoints: null, questionCount: 5 },
      [question()],
    );
    expect(describeReadiness(readiness)).toBe(
      "This campaign can't go to review yet. It still needs a video, image or audio file that has finished processing, a saved reward, at least 15 questions (it has 1).",
    );
  });
});

describe("campaignReadiness by ad format", () => {
  const image = {
    ...READY,
    adFormat: "image" as const,
    mediaUrl: "https://media.test/i.webp",
    teaserUrl: null,
    hlsUrl: null,
    altText: "A flat white on a marble bench",
  };
  const audio = {
    ...READY,
    adFormat: "audio" as const,
    mediaUrl: "https://media.test/a.m4a",
    teaserUrl: null,
    hlsUrl: null,
    transcript: "Welcome to our cafe, where every cup is poured by hand.",
  };

  it("needs no stream for an image or audio, but the accessible text", () => {
    expect(campaignReadiness(image, BANK_OF_NINE).gaps).toEqual([]);
    expect(campaignReadiness(audio, BANK_OF_NINE).gaps).toEqual([]);
    expect(campaignReadiness({ ...image, altText: null }, BANK_OF_NINE).gaps).toEqual(["alt_text"]);
    expect(campaignReadiness({ ...image, altText: "Cat" }, BANK_OF_NINE).gaps).toEqual([
      "alt_text",
    ]);
    expect(campaignReadiness({ ...audio, transcript: "  " }, BANK_OF_NINE).gaps).toEqual([
      "transcript",
    ]);
  });

  it("asks for the file when it has not been processed yet", () => {
    expect(campaignReadiness({ ...image, mediaUrl: null }, BANK_OF_NINE).gaps).toEqual(["video"]);
    expect(
      describeReadiness(
        campaignReadiness({ ...audio, mediaUrl: null, transcript: null }, BANK_OF_NINE),
      ),
    ).toContain("transcript");
  });

  it("does not ask a video for alt text or a transcript", () => {
    expect(campaignReadiness(READY, BANK_OF_NINE).gaps).toEqual([]);
  });
});
