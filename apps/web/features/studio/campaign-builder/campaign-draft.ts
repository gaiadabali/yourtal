import type { CampaignKind, CampaignScoringRule } from "@yourtal/contracts/campaign";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";

export type DraftBonusRule = Exclude<CampaignScoringRule, "per_question">;
import type { CampaignChapter } from "./campaign-chapter";
import { estimateDataMb, totalDurationSeconds } from "./campaign-chapter";
import type { CampaignDraftStatus } from "./campaign-draft-status";
import type { QuestionDraft } from "../question-bank/question-draft";
import { toPublishableQuestionInput } from "../question-bank/question-draft-to-question";

/**
 * The campaign builder's authoring-time shape. `kind`/`scoringRule` are
 * `import type`-only from `@yourtal/contracts/campaign` (free —
 * `verbatimModuleSyntax` erases type-only imports) so this file never
 * drags the ~96 KB gz Zod runtime `campaignSchema` carries into a
 * client-reachable module (docs/13b-typescript-standards.md §8).
 *
 * This is intentionally NOT `Campaign` — it carries authoring-only fields
 * (chapters, video upload state, targeting, budget, review status,
 * rejection reason) the published contract has no reason to model, plus
 * looser field types mid-authoring (`rewardPoints: number`, not the
 * branded `Points`) since a draft is allowed to be incomplete or
 * momentarily invalid while someone is typing. `campaign-entry-preview.tsx`
 * renders the same facts the real entry card contract requires (duration,
 * data cost, reward, question count, scoring rule) computed straight off
 * this shape via `campaign-preview-format.ts`'s dependency-free helpers —
 * see that file's doc comment for why it does not construct and render an
 * actual `Campaign` through the real `CampaignEntryCard` component.
 */
export interface CampaignVideoUpload {
  fileName: string | null;
  status: "idle" | "uploading" | "processing" | "ready" | "failed";
  progressPercent: number;
  /** The real media asset id (7.2), once `initiate` has returned one — `null` until then, and in mock mode always. */
  assetId?: string | null;
  /** Set only on a real `failed` status (7.2's `ready` callback, or a client-side upload error) — never shown for the mock simulation, which never fails. */
  failureReason?: string | null;
  /** An image's display copy or an audio file, once processed (video uses `hlsUrl`, which the editor never plays). */
  mediaUrl?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  /** The real length the worker measured; audio's replaces the intended length. */
  durationSeconds?: number | null;
}

export interface CampaignTargeting {
  interests: string[];
  districts: string[];
}

export interface CampaignBudget {
  totalBudgetPoints: number;
  dailyCapPoints: number | null;
}

/** The reward and budget as the server holds them, so the editor can tell what is not saved yet. */
export interface SavedRewardConfig {
  rewardPoints: number;
  accuracyBonusPoints: number;
  allocationId: string;
  totalBudgetPoints: number;
  dailyCapPoints: number | null;
  /** The question count the server mirrors; `null` while the draft is on an old scoring rule (it re-saves on the next edit). */
  questionCount: number | null;
}

export interface CampaignDraft {
  id: string;
  businessId: string;
  title: string;
  synopsis: string;
  merchantName: string;
  kind: CampaignKind;
  /** What the creative is; fixed at creation, and the upload must match it. A Short is a `video` of kind `quick`. */
  adFormat: AdFormat;
  /** Required before review for an image (alt text) or audio (transcript); empty for a video. */
  altText: string;
  transcript: string;
  video: CampaignVideoUpload;
  chapters: CampaignChapter[];
  rewardPoints: number;
  /** The author's first-time-bonus choice. The server mirrors every draft as `per_question`; this stays the two-way switch the editor shows. */
  scoringRule: DraftBonusRule;
  targeting: CampaignTargeting;
  /** Deeper-profile targeting (profile levels): empty lists include everyone. Codes are the closed lists in `@yourtal/contracts/profile/levels`. */
  targetOccupations: string[];
  targetSpendCategories: string[];
  /** How people take part: `online` is the in-app watch, anything else is proved by a code. */
  participationChannel: string;
  budget: CampaignBudget;
  questionBank: QuestionDraft[];
  status: CampaignDraftStatus;
  rejectionReason: string | null;
  updatedAt: string;
  /** 7.3's real fields (`update-campaign-draft.schema.ts`) — mock mode carries sensible defaults for all of these; live mode maps them from/to the real API. Free-form strings (not the real Zod enums) so this client-reachable module never imports `@yourtal/jurisdiction`/`@yourtal/contracts` enum VALUES — see `campaign-draft-live-mapping.ts`'s doc comment. */
  contentCategory: string;
  audience: string;
  startsAt: string;
  endsAt: string;
  openViewing: boolean;
  teaserStartSeconds: number;
  captionsUrl: string | null;
  /**
   * The reward config's own half (`campaignRewardConfigSchema`), not
   * returned by `GET`/list — only by a successful `PUT .../reward`
   * (7.3.c). `null`/`0` on a fresh load (mock or a live page reload) is
   * the honest "not set this session" state, not a fabricated zero.
   */
  allocationId: string | null;
  accuracyBonusPoints: number;
  /** How many questions each viewer is asked: the author's pick, 3 to 10 (default 5). */
  questionCount: number;
  /** The server's own priced value for one completion (base + bonus), in the business's own currency — 7.3.h. `null` until a real `PUT .../reward` has returned one this session. */
  rewardValueMinorUnits: number | null;
  rewardCurrency: string | null;
  /**
   * Live mode only: the reward config the server holds (`null` when none is saved yet).
   * Left out in mock mode, where nothing is ever saved or "not saved".
   */
  savedReward?: SavedRewardConfig | null;
  /** The campaign's real length and asked-question count as the API holds them (`null` in mock mode, or before the server knows). Chapters alone cannot give these: a campaign with a ready video often has none. */
  durationSeconds: number | null;
  questionsAsked: number | null;
}

/**
 * A ready video's real length wins (the API's own figure, the same one the
 * viewer's campaign page shows). Before that, the chapters the author is
 * laying out; with neither, whatever the server holds.
 */
export function draftDurationSeconds(draft: CampaignDraft): number {
  const known = draft.durationSeconds ?? 0;
  // An image's figure is its view time and an audio clip's is its length: chapters are for video.
  if (draft.adFormat !== "video") return known;
  if (draft.video.status === "ready" && known > 0) return known;
  const fromChapters = totalDurationSeconds(draft.chapters);
  return fromChapters > 0 ? fromChapters : known;
}

/**
 * Live mode: the video's real length is only known once it has been processed. Before
 * that the length on file is a placeholder, and chapters laid out meanwhile are not a
 * length either, so the preview says "pending" rather than a figure that then changes.
 */
export function draftDurationPending(draft: CampaignDraft, isLiveMode: boolean): boolean {
  // An image's view time is the author's own number, so there is nothing to wait for.
  return isLiveMode && draft.adFormat !== "image" && draft.video.status !== "ready";
}

/** How many questions a viewer will be asked: the author's pick. Not the size of the question bank, which only has to be big enough to draw from. */
export function draftQuestionsAsked(draft: CampaignDraft): number {
  return draft.questionCount;
}

export function draftEstimatedDataMb(draft: CampaignDraft): number {
  return estimateDataMb(draftDurationSeconds(draft));
}

/** How many questions are actually complete enough to be asked — an empty or half-written draft question does not count. */
export function draftCompleteQuestionCount(draft: CampaignDraft): number {
  return draft.questionBank.filter((question) => toPublishableQuestionInput(question) !== null)
    .length;
}

const MAX_TITLE_LENGTH = 140;
const MAX_SYNOPSIS_LENGTH = 500;

export interface CampaignDraftFormValues {
  title: string;
  synopsis: string;
  rewardPoints: number;
  totalBudgetPoints: number;
}

export function draftFormValues(draft: CampaignDraft): CampaignDraftFormValues {
  return {
    title: draft.title,
    synopsis: draft.synopsis,
    rewardPoints: draft.rewardPoints,
    totalBudgetPoints: draft.budget.totalBudgetPoints,
  };
}

/** A form error is a catalogue code (`campaignBuilder.validation.<code>`), worded for the viewer by `campaignFormErrorText`. */
export type CampaignFormErrorCode =
  | "titleRequired"
  | "titleTooLong"
  | "synopsisRequired"
  | "synopsisTooLong"
  | "rewardNegative"
  | "budgetRequired";

export type CampaignDraftFieldErrors = Partial<
  Record<keyof CampaignDraftFormValues, CampaignFormErrorCode>
>;

export function campaignFormErrorText(
  t: (key: string, values?: Record<string, number>) => string,
  code: string,
): string {
  const max = code.startsWith("title") ? MAX_TITLE_LENGTH : MAX_SYNOPSIS_LENGTH;
  return t(`campaignBuilder.validation.${code}`, { max });
}

/**
 * Validates the editable text/number fields of a draft — the fields a form
 * field can get wrong by itself (title too long, negative reward). It
 * deliberately does NOT re-validate cross-field platform rules that already
 * have their own dedicated, explanatory evaluator (the bank-size rule in
 * `question-bank-rules.ts`, the reward/data-cost ratio in
 * `campaign-reward-risk.ts`) — those are advisories with their own richer
 * messaging, not a pass/fail this function should flatten into one error.
 *
 * Takes the flat `CampaignDraftFormValues` (not the full `CampaignDraft`) so
 * it can be called directly as-is from both a unit test and
 * `campaign-draft-form.ts`'s React Hook Form resolver, which only ever has
 * the form's own field values in hand, never the whole draft.
 *
 * Hand-rolled rather than a `zod/mini` schema: this runs in a client leaf
 * (`campaign-editor.tsx`) on every keystroke of a route that was, in an
 * earlier version of this file, ~13 KB gz over the 200 KB hard gate —
 * measured, not assumed (see this ticket's report). `zod/mini`'s shared
 * parsing core (regex tables for uuid/email/iso formats this schema never
 * used, the check/pipe machinery) still cost ~20 KB gz on its own even for
 * these four trivial checks, confirmed by inspecting the actual produced
 * chunk. Four `if` statements validate exactly the same four rules for
 * zero bytes, which is the better trade for a form this small — `zod/mini`
 * remains the right tool for a real discriminated-union shape, just not for
 * this one. YT-0525 wired React Hook Form on top of this exact function
 * (via `campaign-draft-form.ts`'s hand-written resolver) instead of
 * replacing it with a schema, for the same measured reason.
 */
export function validateCampaignDraftForm(
  values: CampaignDraftFormValues,
): CampaignDraftFieldErrors {
  const errors: CampaignDraftFieldErrors = {};

  if (values.title.trim().length === 0) {
    errors.title = "titleRequired";
  } else if (values.title.length > MAX_TITLE_LENGTH) {
    errors.title = "titleTooLong";
  }

  if (values.synopsis.trim().length === 0) {
    errors.synopsis = "synopsisRequired";
  } else if (values.synopsis.length > MAX_SYNOPSIS_LENGTH) {
    errors.synopsis = "synopsisTooLong";
  }

  if (!Number.isFinite(values.rewardPoints) || values.rewardPoints < 0) {
    errors.rewardPoints = "rewardNegative";
  }

  if (!Number.isFinite(values.totalBudgetPoints) || values.totalBudgetPoints <= 0) {
    errors.totalBudgetPoints = "budgetRequired";
  }

  return errors;
}
