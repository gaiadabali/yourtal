import { describe, expect, it } from "vitest";
import { apiDraftToWebDraft } from "./campaign-draft-live-mapping";
import type { ApiCampaignDraft } from "./campaign-draft-live-response";
import { createEmptyCampaignDraft } from "./campaign-draft-fixtures";
import { liveApiDraft } from "./campaign-draft-live-fixtures";
import {
  draftBudgetIssue,
  draftRewardConfigUnsaved,
  draftRewardUnsaved,
  rewardConfigFieldTab,
  rewardConfigGap,
  rewardConfigPatchFor,
  rewardErrorText,
  rewardFailureField,
  savedRewardPatch,
} from "./campaign-reward-patch";

const BUSINESS_ID = "00000000-0000-4000-8000-000000000602";

function draftWith(budget: { totalBudgetPoints: number; dailyCapPoints: number | null }) {
  const draft = createEmptyCampaignDraft(BUSINESS_ID, "Kopi Kenangan");
  return {
    ...draft,
    rewardPoints: 100,
    accuracyBonusPoints: 20,
    scoringRule: "base_plus_accuracy_bonus" as const,
    budget,
  };
}

describe("draftBudgetIssue (14.2)", () => {
  it("accepts no cap, and a cap between one completion and the budget", () => {
    expect(draftBudgetIssue(draftWith({ totalBudgetPoints: 1_000, dailyCapPoints: null }))).toBe(
      null,
    );
    expect(draftBudgetIssue(draftWith({ totalBudgetPoints: 1_000, dailyCapPoints: 120 }))).toBe(
      null,
    );
  });

  it("names the rule a budget breaks", () => {
    expect(draftBudgetIssue(draftWith({ totalBudgetPoints: 119, dailyCapPoints: null }))).toBe(
      "budgetBelowOneCompletion",
    );
    expect(draftBudgetIssue(draftWith({ totalBudgetPoints: 1_000, dailyCapPoints: 119 }))).toBe(
      "dailyCapBelowOneCompletion",
    );
    expect(draftBudgetIssue(draftWith({ totalBudgetPoints: 1_000, dailyCapPoints: 1_001 }))).toBe(
      "dailyCapAboveBudget",
    );
  });
});

describe("rewardConfigPatchFor (14.2)", () => {
  it("sends the budget and daily cap with the reward", () => {
    const draft = {
      ...draftWith({ totalBudgetPoints: 5_000, dailyCapPoints: 600 }),
      allocationId: "alloc-1",
    };
    expect(rewardConfigPatchFor(draft)).toEqual({
      allocationId: "alloc-1",
      questionCount: 5,
      rewardPointsPerCompletion: 100,
      accuracyBonusPoints: 20,
      maxPointsForCampaign: 5_000,
      dailyCapPoints: 600,
    });
  });

  it("sends no accuracy bonus for a fixed reward, whatever number was left in the field", () => {
    const draft = {
      ...draftWith({ totalBudgetPoints: 5_000, dailyCapPoints: null }),
      scoringRule: "base_only" as const,
      allocationId: "alloc-1",
    };
    expect(rewardConfigPatchFor(draft)?.accuracyBonusPoints).toBe(0);
    // And one completion is the base alone, so a budget of exactly that is enough.
    expect(
      draftBudgetIssue({ ...draft, budget: { totalBudgetPoints: 100, dailyCapPoints: null } }),
    ).toBe(null);
  });

  it("sends a budget never set as 0, never raised to one completion", () => {
    const draft = {
      ...draftWith({ totalBudgetPoints: 0, dailyCapPoints: null }),
      allocationId: "alloc-1",
    };
    expect(rewardConfigPatchFor(draft)?.maxPointsForCampaign).toBe(0);
  });

  it("is null until the funding is chosen", () => {
    expect(
      rewardConfigPatchFor(draftWith({ totalBudgetPoints: 5_000, dailyCapPoints: null })),
    ).toBe(null);
  });
});

describe("apiDraftToWebDraft (14.2)", () => {
  it("shows the saved districts, budget, daily cap and funding when a campaign is reopened", () => {
    const api = {
      id: "11111111-1111-4111-8111-111111111111",
      businessId: BUSINESS_ID,
      region: "AU",
      kind: "long_form",
      adFormat: "video",
      mediaUrl: null,
      altText: null,
      transcript: null,
      imageWidth: null,
      imageHeight: null,
      title: "t",
      synopsis: "s",
      durationSeconds: 600,
      contentCategory: "food-and-drink",
      audience: "all_ages",
      lifecycleState: "draft",
      rejectionReason: null,
      startsAt: "2026-10-20T00:00:00.000Z",
      endsAt: "2026-11-20T00:00:00.000Z",
      openViewing: false,
      teaserStartSeconds: 0,
      posterFrameSeconds: null,
      declaredInterests: [],
      chapters: [],
      captionsUrl: null,
      posterUrl: null,
      teaserUrl: null,
      hlsUrl: null,
      rewardPoints: 100,
      questionCount: 3,
      scoringRule: "base_plus_accuracy_bonus",
      publishedAt: null,
      targetDistricts: ["Bondi"],
      targetOccupations: [],
      targetSpendCategories: [],
      participationChannel: "online",
      rewardConfig: {
        allocationId: "alloc-1",
        rewardPointsPerCompletion: 100,
        accuracyBonusPoints: 20,
        maxPointsForCampaign: 5_000,
        dailyCapPoints: 600,
      },
    } satisfies ApiCampaignDraft;
    const draft = apiDraftToWebDraft(api, "Kopi Kenangan");
    expect(draft.targeting.districts).toEqual(["Bondi"]);
    expect(draft.budget).toEqual({ totalBudgetPoints: 5_000, dailyCapPoints: 600 });
    expect(draft.allocationId).toBe("alloc-1");
    expect(draft.accuracyBonusPoints).toBe(20);
    // An old rule is not a per-question mirror: the count starts at the default and the reward re-saves.
    expect(draft.questionCount).toBe(5);
    expect(draft.savedReward?.questionCount).toBeNull();
  });

  it("reads a per-question mirror as the author's count, and the bonus as the editor's switch", () => {
    const api = liveApiDraft({
      rewardPoints: 100,
      questionCount: 8,
      scoringRule: "per_question",
      rewardConfig: {
        allocationId: "alloc-1",
        rewardPointsPerCompletion: 100,
        accuracyBonusPoints: 20,
        maxPointsForCampaign: 5_000,
        dailyCapPoints: null,
      },
    });
    const draft = apiDraftToWebDraft(api, "Kopi Kenangan");
    expect(draft.questionCount).toBe(8);
    expect(draft.scoringRule).toBe("base_plus_accuracy_bonus");
    expect(draft.savedReward?.questionCount).toBe(8);
    expect(draftRewardConfigUnsaved({ ...draft, questionCount: 6 })).toBe(true);
    expect(rewardConfigPatchFor({ ...draft, questionCount: 6 })?.questionCount).toBe(6);
  });
});

describe("rewardErrorText (2.10.b, F127)", () => {
  const t = () => "That funding is a receipt package.";
  it("words a receipt package refusal from the catalogue, not the server's id-bearing message", () => {
    expect(
      rewardErrorText(
        { message: "allocation abc is a receipt package", code: "allocation_not_campaign_funding" },
        t,
      ),
    ).toBe("That funding is a receipt package.");
  });
  it("words a missing budget from the catalogue", () => {
    expect(rewardErrorText({ message: "english", code: "budget_below_one_completion" }, t)).toBe(
      "That funding is a receipt package.",
    );
  });
  it("keeps the server's message for any other refusal", () => {
    expect(rewardErrorText({ message: "reward too high", code: "reward_exceeds_ceiling" }, t)).toBe(
      "reward too high",
    );
    expect(rewardErrorText({ message: "network error" }, t)).toBe("network error");
  });
});

describe("rewardErrorText (B4: the F14 limit, in plain words)", () => {
  const t = (key: string, values?: Record<string, number>) => `${key} ${JSON.stringify(values)}`;
  it("uses the limit for this video's length from the refusal's details", () => {
    expect(
      rewardErrorText(
        {
          message: "server wording",
          code: "reward_exceeds_ceiling",
          details: { maxPoints: 2, durationSeconds: 20, hasBonus: false },
        },
        t,
      ),
    ).toBe('campaignBuilder.reward.errors.ceilingFixed {"max":2,"seconds":20}');
  });
  it("uses the bonus wording only when the refused config had a bonus", () => {
    expect(
      rewardErrorText(
        {
          message: "x",
          code: "reward_exceeds_ceiling",
          details: { maxPoints: 2, durationSeconds: 20, hasBonus: true },
        },
        t,
      ),
    ).toContain("ceilingWithBonus");
  });
  it("says a very short video cannot pay a reward at all", () => {
    expect(
      rewardErrorText(
        {
          message: "x",
          code: "reward_exceeds_ceiling",
          details: { maxPoints: 0, durationSeconds: 5, hasBonus: false },
        },
        t,
      ),
    ).toContain("ceilingTooShort");
  });
  it("falls back to the server's message when the refusal carries no numbers", () => {
    expect(rewardErrorText({ message: "server wording", code: "reward_exceeds_ceiling" }, t)).toBe(
      "server wording",
    );
  });
});

describe("what is saved (B3)", () => {
  const saved = {
    rewardPoints: 2,
    accuracyBonusPoints: 0,
    allocationId: "alloc-1",
    totalBudgetPoints: 500,
    dailyCapPoints: 50,
    questionCount: 5,
  };
  const base = createEmptyCampaignDraft(BUSINESS_ID, "Kopi Kenangan");

  it("never calls anything unsaved in mock mode, where nothing is ever saved", () => {
    expect(draftRewardUnsaved({ ...base, rewardPoints: 9 })).toBe(false);
    expect(draftRewardConfigUnsaved({ ...base, rewardPoints: 9 })).toBe(false);
  });

  it("flags a reward that differs from the saved one, and a first reward when none is saved", () => {
    const withSaved = {
      ...base,
      rewardPoints: 2,
      allocationId: "alloc-1",
      budget: { totalBudgetPoints: 500, dailyCapPoints: 50 },
      savedReward: saved,
    };
    expect(draftRewardUnsaved(withSaved)).toBe(false);
    expect(draftRewardConfigUnsaved(withSaved)).toBe(false);
    expect(draftRewardUnsaved({ ...withSaved, rewardPoints: 5 })).toBe(true);
    expect(draftRewardUnsaved({ ...base, rewardPoints: 5, savedReward: null })).toBe(true);
    expect(draftRewardUnsaved({ ...base, rewardPoints: 0, savedReward: null })).toBe(false);
    // Funding and budget count for the config, not for the reward numbers.
    expect(draftRewardUnsaved({ ...withSaved, allocationId: "alloc-2" })).toBe(false);
    expect(draftRewardConfigUnsaved({ ...withSaved, allocationId: "alloc-2" })).toBe(true);
    expect(
      draftRewardConfigUnsaved({
        ...withSaved,
        budget: { totalBudgetPoints: 9, dailyCapPoints: 50 },
      }),
    ).toBe(true);
  });

  it("hands back only the saved reward, funding and budget", () => {
    const patch = savedRewardPatch({ ...base, rewardPoints: 2, savedReward: saved });
    expect(Object.keys(patch).sort()).toEqual([
      "accuracyBonusPoints",
      "allocationId",
      "budget",
      "questionCount",
      "rewardCurrency",
      "rewardPoints",
      "rewardValueMinorUnits",
      "savedReward",
    ]);
  });
});

describe("rewardFailureField and rewardConfigGap (10.7.b, 10.7.c)", () => {
  it("puts the reward ceiling on the reward field, never the budget", () => {
    expect(rewardFailureField("reward_exceeds_ceiling")).toBe("rewardPoints");
    expect(rewardFailureField("accuracy_bonus_too_high")).toBe("rewardPoints");
    expect(rewardConfigFieldTab("rewardPoints")).toBe("reward");
  });

  it("puts budget refusals on the budget field and funding refusals on the funding field", () => {
    expect(rewardFailureField("budget_below_one_completion")).toBe("budget");
    expect(rewardFailureField("daily_cap_above_budget")).toBe("budget");
    expect(rewardConfigFieldTab("budget")).toBe("budget");
    expect(rewardFailureField("allocation_not_campaign_funding")).toBe("allocation");
    expect(rewardFailureField("something_else")).toBe("save");
    expect(rewardConfigFieldTab("save")).toBeNull();
  });

  const base = createEmptyCampaignDraft("00000000-0000-4000-8000-000000000601", "Kopi");

  it("names the missing funding whichever tab asks", () => {
    const draft = {
      ...base,
      rewardPoints: 2,
      budget: { totalBudgetPoints: 100, dailyCapPoints: null },
    };
    expect(rewardConfigGap(draft, 2)).toEqual({ field: "allocation", reason: "required" });
    expect(rewardConfigGap(draft, 0)).toEqual({ field: "allocation", reason: "none" });
  });

  it("names the budget once funding is chosen, and is clear when both are set", () => {
    const funded = { ...base, rewardPoints: 2, allocationId: "alloc_1" };
    expect(rewardConfigGap(funded, 1)).toEqual({
      field: "budget",
      reason: "budgetBelowOneCompletion",
    });
    expect(
      rewardConfigGap({ ...funded, budget: { totalBudgetPoints: 100, dailyCapPoints: null } }, 1),
    ).toBeNull();
  });
});
