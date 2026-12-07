import { describe, expect, it } from "vitest";
import { setRewardBasketSchema } from "@yourtal/contracts/reward/reward-basket";
import type {
  CampaignDraft,
  CampaignDraftRepository,
} from "../studio/persistence/campaign-draft.repository";
import type {
  BasketReplacement,
  BasketRepository,
  StoredBasket,
} from "./persistence/basket.repository";
import { getBasket, setBasket, toBasketView } from "./basket.use-cases";
import { toHttp } from "./basket.controller";

const CAMPAIGN = "00000000-0000-4000-8000-000000000001";
const TARGET = { businessId: "business-1", campaignId: CAMPAIGN };

const DRAFT: CampaignDraft = {
  id: CAMPAIGN,
  businessId: "business-1",
  region: "AU",
  kind: "long_form",
  title: "Test campaign",
  synopsis: "synopsis",
  durationSeconds: 1_200,
  contentCategory: "food-and-drink",
  audience: "all_ages",
  lifecycleState: "draft",
  rejectionReason: null,
  startsAt: new Date().toISOString(),
  endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  openViewing: false,
  teaserStartSeconds: 0,
  posterFrameSeconds: null,
  declaredInterests: [],
  chapters: [],
  captionsUrl: null,
  posterUrl: null,
  teaserUrl: null,
  hlsUrl: null,
  adFormat: "video",
  mediaUrl: null,
  altText: null,
  transcript: null,
  imageWidth: null,
  imageHeight: null,
  rewardPoints: null,
  questionCount: null,
  scoringRule: null,
  publishedAt: null,
  targetDistricts: [],
  rewardConfig: null,
};

function drafts(draft: CampaignDraft | null = DRAFT): CampaignDraftRepository {
  const unused = () => Promise.reject(new Error("not used"));
  return {
    create: unused,
    findById: () => Promise.resolve(draft),
    listByBusiness: unused,
    findByIdAnyBusiness: unused,
    listInReview: unused,
    update: unused,
    patchRewardMirror: unused,
    transitionLifecycle: unused,
  };
}

/** Stores what it is given, as the Drizzle repository does (counters at zero). */
function baskets(
  initial: StoredBasket | null = null,
): BasketRepository & { saved: BasketReplacement[] } {
  let current = initial;
  const saved: BasketReplacement[] = [];
  return {
    saved,
    find: () => Promise.resolve(current),
    replace: (input) => {
      saved.push(input);
      current = {
        campaignId: input.campaignId,
        region: input.region,
        cash: input.cash === null ? null : { ...input.cash, paidMinor: 0, refundedMinor: 0 },
        lines: input.lines.map((line) => ({ ...line, issuedUnits: 0 })),
      };
      return Promise.resolve(current);
    },
  };
}

const BODY = setRewardBasketSchema.parse({
  cash: { currency: "AUD", depositMinor: 50_000, perViewerMinor: 500, thresholdCorrect: 3 },
  lines: [
    {
      lineNo: 1,
      kind: "freebie",
      title: "Free coffee",
      unitsPerViewer: 1,
      thresholdCorrect: null,
      maxUnits: 100,
      listingId: null,
      validDays: 30,
    },
  ],
});

describe("setBasket", () => {
  it("stores cash and lines for a draft when the simulation is on", async () => {
    const store = baskets();
    const result = await setBasket(
      { drafts: drafts(), baskets: store, cashSimEnabled: true },
      TARGET,
      BODY,
    );
    const view = result._unsafeUnwrap();
    expect(view.cash).toMatchObject({
      depositMinor: 50_000,
      refundableMinor: 50_000,
      simulated: true,
    });
    expect(view.lines).toHaveLength(1);
    expect(store.saved[0]?.region).toBe("AU");
  });

  it("refuses when the campaign was submitted between the draft check and the locked write", async () => {
    const store: BasketRepository = {
      find: () => Promise.resolve(null),
      replace: () => Promise.resolve("campaign_not_draft"),
    };
    const result = await setBasket(
      { drafts: drafts(), baskets: store, cashSimEnabled: true },
      TARGET,
      BODY,
    );
    expect(result._unsafeUnwrapErr()).toEqual({ code: "campaign_not_draft" });
  });

  it("refuses cash when the simulation is off, and stores nothing", async () => {
    const store = baskets();
    const result = await setBasket(
      { drafts: drafts(), baskets: store, cashSimEnabled: false },
      TARGET,
      BODY,
    );
    expect(result._unsafeUnwrapErr()).toEqual({ code: "cash_sim_disabled" });
    expect(store.saved).toHaveLength(0);
  });

  it("still takes a non-cash basket when the simulation is off", async () => {
    const result = await setBasket(
      { drafts: drafts(), baskets: baskets(), cashSimEnabled: false },
      TARGET,
      { ...BODY, cash: null },
    );
    expect(result._unsafeUnwrap()).toMatchObject({ cashAvailable: false, cash: null });
  });

  it("refuses cash in the other region's currency", async () => {
    const idDraft: CampaignDraft = { ...DRAFT, region: "ID" };
    const result = await setBasket(
      { drafts: drafts(idDraft), baskets: baskets(), cashSimEnabled: true },
      TARGET,
      BODY,
    );
    expect(result._unsafeUnwrapErr()).toEqual({
      code: "cash_currency_mismatch",
      expected: "IDR",
    });
  });

  it("refuses a campaign that has left draft, and one that is not this business's", async () => {
    const live: CampaignDraft = { ...DRAFT, lifecycleState: "live" };
    const deps = { baskets: baskets(), cashSimEnabled: true };
    expect(
      (await setBasket({ ...deps, drafts: drafts(live) }, TARGET, BODY))._unsafeUnwrapErr(),
    ).toEqual({ code: "campaign_not_draft" });
    expect(
      (await setBasket({ ...deps, drafts: drafts(null) }, TARGET, BODY))._unsafeUnwrapErr(),
    ).toEqual({ code: "campaign_not_found" });
  });
});

describe("getBasket", () => {
  it("answers an empty basket when none was set", async () => {
    const result = await getBasket(
      { drafts: drafts(), baskets: baskets(), cashSimEnabled: true },
      TARGET,
    );
    expect(result._unsafeUnwrap()).toEqual({
      campaignId: CAMPAIGN,
      region: "AU",
      cashAvailable: true,
      cash: null,
      lines: [],
    });
  });

  it("hides stored cash once the simulation is switched off", () => {
    const stored: StoredBasket = {
      campaignId: CAMPAIGN,
      region: "AU",
      cash: {
        currency: "AUD",
        depositMinor: 1_000,
        perViewerMinor: 100,
        thresholdCorrect: null,
        paidMinor: 300,
        refundedMinor: 0,
      },
      lines: [],
    };
    expect(toBasketView(CAMPAIGN, "AU", stored, false).cash).toBeNull();
    expect(toBasketView(CAMPAIGN, "AU", stored, true).cash?.refundableMinor).toBe(700);
  });
});

describe("toHttp", () => {
  it("answers each refusal with its code", () => {
    expect(toHttp({ code: "campaign_not_found" }).getStatus()).toBe(404);
    for (const code of ["campaign_not_draft", "cash_sim_disabled"] as const) {
      const error = toHttp({ code });
      expect(error.getStatus()).toBe(409);
      expect(error.getResponse()).toMatchObject({ code });
    }
    expect(toHttp({ code: "cash_currency_mismatch", expected: "AUD" }).getResponse()).toMatchObject(
      { code: "cash_currency_mismatch" },
    );
  });
});
