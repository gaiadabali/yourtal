import { describe, expect, it } from "vitest";
import type { CampaignDraft } from "./campaign-draft";
import { draftDurationPending, draftDurationSeconds, draftQuestionsAsked } from "./campaign-draft";
import { submitForReview } from "./campaign-draft-actions";
import {
  completeQuestionBank as bankOf,
  createEmptyCampaignDraft,
} from "./campaign-draft-fixtures";
import {
  apiCampaignDraftSchema,
  apiDraftToWebDraft,
  newCampaignDraftDefaults,
} from "./campaign-draft-live-mapping";
import { liveApiDraft, liveDraft } from "./campaign-draft-live-fixtures";
import { detailsPatchFor, detailsSaveKey } from "./campaign-details-save";
import { submitGapsFromRefusal, submitReadiness } from "./campaign-submit-readiness";

const COPY = { title: "Untitled campaign", synopsis: "" };

/** An image campaign with everything review needs except what a test removes. */
function readyImage(overrides: Partial<CampaignDraft> = {}): CampaignDraft {
  return {
    ...liveDraft({
      title: "Offer",
      synopsis: "Two for one.",
      adFormat: "image",
      mediaUrl: "https://media.test/offer.webp",
      posterUrl: "https://media.test/poster.webp",
      altText: "Two coffees on a table",
      durationSeconds: 8,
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

describe("creating a campaign with a format (request mapping)", () => {
  it("defaults to a standard video, exactly as before", () => {
    const body = newCampaignDraftDefaults(COPY);
    expect(body).toMatchObject({ format: "video", kind: "long_form", durationSeconds: 60 });
  });

  it("maps an image to format image, kind long_form and its view time", () => {
    const body = newCampaignDraftDefaults(COPY, {
      format: "image",
      kind: "long_form",
      durationSeconds: 12,
    });
    expect(body).toMatchObject({ format: "image", kind: "long_form", durationSeconds: 12 });
  });

  it("maps a Short to a video of kind quick", () => {
    const body = newCampaignDraftDefaults(COPY, {
      format: "video",
      kind: "quick",
      durationSeconds: 60,
    });
    expect(body).toMatchObject({ format: "video", kind: "quick" });
  });

  it("keeps the mock path working: an empty draft carries the format and the chosen length", () => {
    const image = createEmptyCampaignDraft("b", "Kopi", undefined, {
      format: "image",
      kind: "long_form",
      durationSeconds: 15,
    });
    expect(image).toMatchObject({ adFormat: "image", kind: "long_form", durationSeconds: 15 });
    const video = createEmptyCampaignDraft("b", "Kopi");
    expect(video).toMatchObject({ adFormat: "video", durationSeconds: null, altText: "" });
  });
});

describe("reading a draft back from the API", () => {
  it("carries the format, text, size and file of an image", () => {
    const draft = readyImage();
    expect(draft).toMatchObject({
      adFormat: "image",
      altText: "Two coffees on a table",
      transcript: "",
    });
    expect(draft.video).toMatchObject({
      status: "ready",
      mediaUrl: "https://media.test/offer.webp",
    });
  });

  it("treats a server that predates ad formats as a video", () => {
    const {
      adFormat: _format,
      mediaUrl: _url,
      altText: _alt,
      transcript: _transcript,
      imageWidth: _width,
      imageHeight: _height,
      ...old
    } = liveApiDraft();
    const draft = apiDraftToWebDraft(apiCampaignDraftSchema.parse(old), "Kopi");
    expect(draft).toMatchObject({ adFormat: "video", altText: "", transcript: "" });
  });

  it("is ready when the creative exists: the stream for a video, the file for image and audio", () => {
    expect(liveDraft({ hlsUrl: "https://m/index.m3u8" }).video.status).toBe("ready");
    expect(liveDraft({ mediaUrl: "https://m/a.mp3" }).video.status).toBe("idle");
    expect(liveDraft({ adFormat: "audio", mediaUrl: "https://m/a.mp3" }).video.status).toBe(
      "ready",
    );
    expect(liveDraft({ adFormat: "image", hlsUrl: "https://m/index.m3u8" }).video.status).toBe(
      "idle",
    );
  });

  it("uses an image's view time and an audio clip's length as the duration, never chapters", () => {
    const image = readyImage({ chapters: [{ id: "c", title: "x", startSeconds: 500 }] });
    expect(draftDurationSeconds(image)).toBe(8);
    expect(draftDurationPending(image, true)).toBe(false);
    const audio = liveDraft({ adFormat: "audio", durationSeconds: 90 });
    expect(draftDurationSeconds(audio)).toBe(90);
    expect(draftDurationPending(audio, true)).toBe(true);
  });

  it("asks a Short the author's own question count, like any campaign", () => {
    const short = liveDraft({ kind: "quick", questionCount: 7, scoringRule: "per_question" });
    expect(short.kind).toBe("quick");
    expect(draftQuestionsAsked(short)).toBe(7);
  });
});

describe("saving alt text and transcript (patch mapping and dirty tracking)", () => {
  it("sends altText for an image only, and null when it is empty", () => {
    const patch = detailsPatchFor(readyImage());
    expect(patch).toMatchObject({ altText: "Two coffees on a table" });
    expect(patch).not.toHaveProperty("transcript");
    expect(detailsPatchFor(readyImage({ altText: "   " }))).toMatchObject({ altText: null });
  });

  it("sends transcript for audio only", () => {
    const audio = liveDraft({
      title: "Talk",
      adFormat: "audio",
      transcript: "Welcome to our shop",
    });
    const patch = detailsPatchFor(audio);
    expect(patch).toMatchObject({ transcript: "Welcome to our shop" });
    expect(patch).not.toHaveProperty("altText");
  });

  it("sends neither for a video, so its patch is unchanged", () => {
    const patch = detailsPatchFor(liveDraft({ title: "Clip" }));
    expect(patch).not.toHaveProperty("altText");
    expect(patch).not.toHaveProperty("transcript");
  });

  it("marks the details unsaved when the text changes, so the autosave runs", () => {
    const saved = detailsSaveKey(readyImage());
    expect(detailsSaveKey(readyImage({ altText: "A different description" }))).not.toBe(saved);
    expect(detailsSaveKey(readyImage())).toBe(saved);
  });
});

describe("readiness for image and audio", () => {
  it("is ready with a processed image and good alt text", () => {
    expect(submitReadiness(readyImage()).gaps).toEqual([]);
  });

  it("blocks an image with no, or too short, alt text", () => {
    expect(submitReadiness(readyImage({ altText: "" })).gaps).toEqual(["altText"]);
    expect(submitReadiness(readyImage({ altText: "Hi" })).gaps).toEqual(["altText"]);
    expect(submitReadiness(readyImage({ altText: "x".repeat(251) })).gaps).toEqual(["altText"]);
  });

  it("blocks audio with no, or too short, a transcript, and ignores alt text", () => {
    const audio = (transcript: string, altText = "") => ({
      ...readyImage({ altText, transcript }),
      adFormat: "audio" as const,
    });
    expect(submitReadiness(audio("")).gaps).toEqual(["transcript"]);
    expect(submitReadiness(audio("too short")).gaps).toEqual(["transcript"]);
    expect(submitReadiness(audio("A transcript that is long enough to pass")).gaps).toEqual([]);
  });

  it("says the creative is missing, then the text, in the order the tabs show them", () => {
    const fresh = liveDraft({ adFormat: "image" });
    expect(submitReadiness(fresh).gaps).toEqual([
      "synopsis",
      "videoMissing",
      "altText",
      "reward",
      "questions",
    ]);
  });

  it("never asks a video for alt text or a transcript", () => {
    expect(submitReadiness(liveDraft()).gaps).not.toContain("altText");
    expect(submitReadiness(liveDraft()).gaps).not.toContain("transcript");
  });

  it("reads the API's alt_text and transcript gaps from a refusal", () => {
    expect(
      submitGapsFromRefusal({
        code: "campaign_not_ready",
        details: {
          missing: ["video", "alt_text", "transcript"],
          questionsNeeded: 15,
          questionsHave: 15,
        },
      }),
    ).toEqual({
      gaps: ["videoMissing", "altText", "transcript"],
      questionsNeeded: 15,
      questionsHave: 15,
    });
  });

  it("the mock submit also refuses an image without alt text and audio without a transcript", () => {
    const image = readyImage({ altText: "", status: "draft" });
    const refused = submitForReview(image);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.type).toBe("no_alt_text");

    const audio: CampaignDraft = { ...readyImage({ transcript: "" }), adFormat: "audio" };
    const audioRefused = submitForReview(audio);
    expect(audioRefused.ok).toBe(false);
    if (!audioRefused.ok) expect(audioRefused.error.type).toBe("no_transcript");
  });
});
