/** Discriminated unions on `type` for every expected failure Studio's use-cases can produce (docs/13b section 4). */

export interface BusinessNotFoundError {
  readonly type: "business_not_found";
  readonly businessId: string;
}

export interface CampaignNotFoundError {
  readonly type: "campaign_not_found";
  readonly campaignId: string;
}

export interface PersistenceFailedError {
  readonly type: "persistence_failed";
  readonly cause: string;
}

/** A prohibited category for the business's own region (1.1.d, red line-adjacent). */
export interface ProhibitedCategoryError {
  readonly type: "prohibited_category";
  readonly category: string;
}

/** An adult_only category was saved with an audience other than "adult". */
export interface AudienceMustBeAdultError {
  readonly type: "audience_must_be_adult";
  readonly category: string;
}

/** Draft CRUD is refused once the campaign has left `draft` (docs/17: "an advertiser edits freely until they submit"). */
export interface CampaignNotDraftError {
  readonly type: "campaign_not_draft";
}

/** F8: Open Viewing may only be turned on for an all_ages campaign. */
export interface OpenViewingRequiresAllAgesError {
  readonly type: "open_viewing_requires_all_ages";
}

/** 13.9.d: a Short (`quick`) is 60 seconds or less (docs/17 section 1.1). */
export interface QuickTooLongError {
  readonly type: "quick_too_long";
}

/** docs/16 Y: an image or audio campaign broke one of its format's rules (view time, length, Open Viewing, kind). */
export interface InvalidAdFormatError {
  readonly type: "invalid_ad_format";
  readonly reason: "view_time" | "audio_length" | "open_viewing_video_only" | "not_long_form";
}

/** F116: a target district is not a postcode on the campaign's region's area list. */
export interface UnknownDistrictError {
  readonly type: "unknown_district";
  readonly postcodes: readonly string[];
}

export type CreateCampaignDraftError =
  | BusinessNotFoundError
  | ProhibitedCategoryError
  | AudienceMustBeAdultError
  | OpenViewingRequiresAllAgesError
  | QuickTooLongError
  | InvalidAdFormatError
  | PersistenceFailedError;

export type UpdateCampaignDraftError =
  | CampaignNotFoundError
  | CampaignNotDraftError
  | ProhibitedCategoryError
  | AudienceMustBeAdultError
  | OpenViewingRequiresAllAgesError
  | QuickTooLongError
  | InvalidAdFormatError
  | UnknownDistrictError
  | PersistenceFailedError;

export interface PiiRequestError {
  readonly type: "pii_request";
  readonly category: string;
  readonly reason: string;
}

export interface PredictionRequestError {
  readonly type: "prediction_request";
  readonly reason: string;
}

/** TASKS.md 12.3.a: a teen-audience campaign's question bank asked a personal question beyond the universal PII list (`detectTeenPersonalQuestion`). */
export interface TeenPersonalQuestionError {
  readonly type: "teen_personal_question";
  readonly category: string;
  readonly reason: string;
}

export type CreateQuestionError =
  | CampaignNotFoundError
  | PiiRequestError
  | PredictionRequestError
  | TeenPersonalQuestionError
  | PersistenceFailedError;

export interface QuestionNotFoundError {
  readonly type: "question_not_found";
  readonly questionId: string;
}

/** 7.3.i: a PATCH may edit a question's content, never swap it to a different question type. */
export interface QuestionTypeImmutableError {
  readonly type: "question_type_immutable";
}

export type UpdateQuestionError =
  | QuestionNotFoundError
  | QuestionTypeImmutableError
  | CampaignNotFoundError
  | CampaignNotDraftError
  | PiiRequestError
  | PredictionRequestError
  | TeenPersonalQuestionError
  | PersistenceFailedError;

export type RetireQuestionError =
  QuestionNotFoundError | CampaignNotFoundError | CampaignNotDraftError | PersistenceFailedError;

export interface LedgerRefusedError {
  readonly type: "ledger_refused";
  readonly code: string;
  readonly message: string;
}

export interface AllocationNotOwnedError {
  readonly type: "allocation_not_owned";
  readonly allocationId: string;
}

export interface AllocationNotPartnerFundedError {
  readonly type: "allocation_not_partner_funded";
  readonly allocationId: string;
}

/** 2.10.b (F127): a receipt package funds receipt points only, never a campaign's reward. */
export interface AllocationNotCampaignFundingError {
  readonly type: "allocation_not_campaign_funding";
  readonly allocationId: string;
}

/** F14: base + max accuracy bonus exceeds the region's reward_ceiling_points_per_minute, scaled to the campaign's duration. */
export interface RewardExceedsCeilingError {
  readonly type: "reward_exceeds_ceiling";
  /** The region's ceiling, in points PER MINUTE (not for this campaign's length). */
  readonly ceilingPointsPerMinute: number;
  readonly durationSeconds: number;
  /** The most whole points one viewer may earn from this campaign's length, base and bonus together. */
  readonly maxPoints: number;
  /** Whether the refused config carried an accuracy bonus, so the message can leave the bonus out for a fixed reward. */
  readonly hasBonus: boolean;
}

/** 7.3.c: the accuracy bonus exceeds 40% of the base reward. */
export interface AccuracyBonusTooHighError {
  readonly type: "accuracy_bonus_too_high";
}

/** 14.2: a total budget or daily cap that could never pay out as set (`campaignBudgetRefusal`). */
export interface CampaignBudgetInvalidError {
  readonly type:
    "budget_below_one_completion" | "daily_cap_below_one_completion" | "daily_cap_above_budget";
}

export type SetRewardConfigError =
  | CampaignNotFoundError
  | CampaignNotDraftError
  | CampaignBudgetInvalidError
  | AllocationNotOwnedError
  | AllocationNotPartnerFundedError
  | AllocationNotCampaignFundingError
  | RewardExceedsCeilingError
  | AccuracyBonusTooHighError
  | LedgerRefusedError
  | PersistenceFailedError;

export interface NotKybVerifiedError {
  readonly type: "not_kyb_verified";
}

/** 13.3.b: the automated screen blocked the campaign's title or synopsis. */
export interface CreativeBlockedError {
  readonly type: "creative_blocked";
  readonly category: string;
}

/** The draft is missing something review needs (`campaignReadiness`); `missing` names each gap. */
export interface CampaignNotReadyError {
  readonly type: "campaign_not_ready";
  readonly missing: readonly (
    "title" | "synopsis" | "video" | "alt_text" | "transcript" | "reward" | "budget" | "questions"
  )[];
  readonly message: string;
  readonly questionsNeeded: number;
  readonly questionsHave: number;
}

export interface IllegalTransitionError {
  readonly type: "illegal_transition";
  readonly reason: string;
}

export type SubmitCampaignError =
  | CampaignNotFoundError
  | BusinessNotFoundError
  | NotKybVerifiedError
  | CreativeBlockedError
  | CampaignNotReadyError
  | IllegalTransitionError
  | PersistenceFailedError;

export type GetCampaignDraftError = CampaignNotFoundError | PersistenceFailedError;
export type ListCampaignDraftsError = PersistenceFailedError;
export type ListQuestionsError = PersistenceFailedError;

/** TASKS.md 9.2.a: only an `in_review` campaign can be approved or rejected. */
export interface CampaignNotPendingReviewError {
  readonly type: "campaign_not_pending_review";
  readonly state: string;
}

export type ModerateCampaignError =
  | CampaignNotFoundError
  | CampaignNotPendingReviewError
  | ProhibitedCategoryError
  | AudienceMustBeAdultError
  | PiiRequestError
  | PredictionRequestError
  | TeenPersonalQuestionError
  | IllegalTransitionError
  | PersistenceFailedError;

export type ListCampaignModerationQueueError = PersistenceFailedError;
