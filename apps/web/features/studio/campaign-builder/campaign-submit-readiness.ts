import { accessibilityTextProblem } from "@yourtal/contracts/campaign/ad-format";
import { requiredBankSizeForCount } from "@/features/player/question-schedule";
import type { CampaignDraft } from "./campaign-draft";
import { draftCompleteQuestionCount } from "./campaign-draft";
import { draftRewardConfigUnsaved, oneCompletionPoints } from "./campaign-reward-patch";

/** One thing review needs that the draft does not have yet. Each names the tab where it is fixed. */
export type SubmitGap =
  | "title"
  | "synopsis"
  | "videoMissing"
  | "videoProcessing"
  | "altText"
  | "transcript"
  | "reward"
  | "rewardUnsaved"
  | "budget"
  | "questions";

export interface SubmitReadiness {
  gaps: SubmitGap[];
  questionsNeeded: number;
  questionsHave: number;
}

/**
 * What the API needs before it will take a draft into review, worked out here first so
 * the author is told what is missing instead of finding out from a refusal. The API
 * checks the same list (and is the one that decides).
 */
export function submitReadiness(draft: CampaignDraft): SubmitReadiness {
  const gaps: SubmitGap[] = [];
  if (draft.title.trim().length === 0) gaps.push("title");
  if (draft.synopsis.trim().length === 0) gaps.push("synopsis");
  if (draft.video.status === "uploading" || draft.video.status === "processing") {
    gaps.push("videoProcessing");
  } else if (draft.video.status !== "ready") {
    gaps.push("videoMissing");
  }
  // The accessible text is part of the creative: alt text for an image, a transcript for audio.
  if (draft.adFormat === "image" && accessibilityTextProblem("image", draft.altText) !== null) {
    gaps.push("altText");
  }
  if (draft.adFormat === "audio" && accessibilityTextProblem("audio", draft.transcript) !== null) {
    gaps.push("transcript");
  }
  if (draft.rewardPoints <= 0 || draft.savedReward === null) {
    gaps.push("reward");
  } else if (draftRewardConfigUnsaved(draft)) {
    gaps.push("rewardUnsaved");
  } else if (
    draft.budget.totalBudgetPoints <= 0 ||
    draft.budget.totalBudgetPoints < oneCompletionPoints(draft)
  ) {
    // Saved with the reward, so it is only short of one viewer's reward if it was never set.
    gaps.push("budget");
  }
  const questionsNeeded = requiredBankSizeForCount(draft.questionCount);
  const questionsHave = draftCompleteQuestionCount(draft);
  if (questionsHave < questionsNeeded) gaps.push("questions");
  return { gaps, questionsNeeded, questionsHave };
}

const SERVER_GAPS: Record<string, SubmitGap> = {
  title: "title",
  synopsis: "synopsis",
  // "video" is the API's word for the creative file, whatever its format.
  video: "videoMissing",
  alt_text: "altText",
  transcript: "transcript",
  reward: "reward",
  budget: "budget",
  questions: "questions",
};

/** The same list from the API's own `campaign_not_ready` refusal (`details.missing`), or null when it is not one. */
export function submitGapsFromRefusal(failure: {
  code?: string;
  details?: Record<string, unknown>;
}): SubmitReadiness | null {
  if (failure.code !== "campaign_not_ready") return null;
  const missing = failure.details?.["missing"];
  if (!Array.isArray(missing)) return null;
  const gaps = missing.flatMap((item): SubmitGap[] => {
    const gap = typeof item === "string" ? SERVER_GAPS[item] : undefined;
    return gap === undefined ? [] : [gap];
  });
  const number = (value: unknown) => (typeof value === "number" ? value : 0);
  return {
    gaps,
    questionsNeeded: number(failure.details?.["questionsNeeded"]),
    questionsHave: number(failure.details?.["questionsHave"]),
  };
}

const REFUSAL_KEYS: Record<string, string> = {
  illegal_transition: "illegalTransition",
  creative_blocked: "creativeBlocked",
  not_kyb_verified: "notVerified",
  campaign_not_found: "notFound",
  audience_below_floor: "audienceBelowFloor",
};

/** The author's-language text for a refused submit: known codes by catalogue, anything else a generic line, never the server's English. */
export function submitRefusalText(
  failure: { code?: string },
  t: (key: `campaignBuilder.submit.refusal.${string}`) => string,
): string {
  const key = failure.code === undefined ? undefined : REFUSAL_KEYS[failure.code];
  return t(`campaignBuilder.submit.refusal.${key ?? "generic"}`);
}
