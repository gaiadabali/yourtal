import {
  BadRequestException,
  ForbiddenException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { HttpException } from "@nestjs/common";
import type {
  AccuracyBonusTooHighError,
  AllocationNotOwnedError,
  CampaignBudgetInvalidError,
  AllocationNotPartnerFundedError,
  AllocationNotCampaignFundingError,
  AudienceMustBeAdultError,
  BusinessNotFoundError,
  CampaignNotDraftError,
  CampaignNotFoundError,
  CampaignNotPendingReviewError,
  IllegalTransitionError,
  LedgerRefusedError,
  NotKybVerifiedError,
  CreativeBlockedError,
  CampaignNotReadyError,
  OpenViewingRequiresAllAgesError,
  QuickTooLongError,
  InvalidAdFormatError,
  UnknownDistrictError,
  PersistenceFailedError,
  PiiRequestError,
  PredictionRequestError,
  ProhibitedCategoryError,
  QuestionNotFoundError,
  QuestionTypeImmutableError,
  RewardExceedsCeilingError,
  TeenPersonalQuestionError,
} from "./studio.errors";

const logger = new Logger("StudioErrorMapper");

/**
 * F14's limit is per minute, so say what THIS campaign's length allows. No code,
 * and no accuracy bonus unless the config had one.
 */
function rewardCeilingMessage(error: RewardExceedsCeilingError): string {
  const length =
    error.durationSeconds < 120
      ? `${String(error.durationSeconds)}-second`
      : `${String(Math.round(error.durationSeconds / 60))}-minute`;
  if (error.maxPoints === 0) {
    return `A ${length} video is too short to pay a reward.`;
  }
  const points = `${String(error.maxPoints)} ${error.maxPoints === 1 ? "point" : "points"}`;
  return error.hasBonus
    ? `A ${length} video can pay at most ${points} to each viewer, reward and accuracy bonus together. Lower them so they add up to ${String(error.maxPoints)} or less.`
    : `A ${length} video can pay at most ${points} to each viewer. Lower the reward to ${String(error.maxPoints)} or less.`;
}

/** The one adapter (docs/13b section 4) for this module's domain errors. */
export type StudioDomainError =
  | BusinessNotFoundError
  | CampaignNotFoundError
  | CampaignNotDraftError
  | CampaignNotPendingReviewError
  | ProhibitedCategoryError
  | AudienceMustBeAdultError
  | PiiRequestError
  | PredictionRequestError
  | TeenPersonalQuestionError
  | QuestionNotFoundError
  | QuestionTypeImmutableError
  | AllocationNotOwnedError
  | AllocationNotPartnerFundedError
  | AllocationNotCampaignFundingError
  | RewardExceedsCeilingError
  | AccuracyBonusTooHighError
  | CampaignBudgetInvalidError
  | LedgerRefusedError
  | NotKybVerifiedError
  | CreativeBlockedError
  | CampaignNotReadyError
  | IllegalTransitionError
  | OpenViewingRequiresAllAgesError
  | QuickTooLongError
  | InvalidAdFormatError
  | UnknownDistrictError
  | PersistenceFailedError;

export function mapStudioErrorToHttpException(error: StudioDomainError): HttpException {
  switch (error.type) {
    case "business_not_found":
      return new NotFoundException({
        code: "business_not_found",
        message: `business ${error.businessId} was not found`,
      });
    case "campaign_not_found":
      return new NotFoundException({
        code: "campaign_not_found",
        message: `campaign ${error.campaignId} was not found`,
      });
    case "campaign_not_draft":
      return new BadRequestException({
        code: "campaign_not_draft",
        message: "this campaign has left draft; an advertiser edits freely only until submission",
      });
    case "campaign_not_pending_review":
      return new BadRequestException({
        code: "campaign_not_pending_review",
        message: `this campaign is "${error.state}", not "in_review" -- there is nothing for a moderator to decide`,
      });
    case "prohibited_category":
      return new BadRequestException({
        code: "prohibited_category",
        message: `"${error.category}" is a prohibited content category in this business's region`,
      });
    case "audience_must_be_adult":
      return new BadRequestException({
        code: "audience_must_be_adult",
        message: `"${error.category}" is adult_only in this business's region; audience must be "adult"`,
      });
    case "pii_request":
      return new BadRequestException({ code: "pii_request", message: error.reason });
    case "prediction_request":
      return new BadRequestException({ code: "prediction_request", message: error.reason });
    case "teen_personal_question":
      return new BadRequestException({
        code: "teen_personal_question",
        message: error.reason,
      });
    case "question_not_found":
      return new NotFoundException({
        code: "question_not_found",
        message: `no question ${error.questionId} was found for this campaign`,
      });
    case "question_type_immutable":
      return new BadRequestException({
        code: "question_type_immutable",
        message:
          "a question's type cannot change on edit -- retire it and author a new one instead",
      });
    case "allocation_not_owned":
      return new BadRequestException({
        code: "allocation_not_owned",
        message: `allocation ${error.allocationId} does not belong to this business`,
      });
    case "allocation_not_partner_funded":
      return new BadRequestException({
        code: "allocation_not_partner_funded",
        message: `allocation ${error.allocationId} is not partner-funded`,
      });
    case "allocation_not_campaign_funding":
      return new BadRequestException({
        code: "allocation_not_campaign_funding",
        message: `allocation ${error.allocationId} is a receipt package and funds receipt points only, not a campaign`,
      });
    case "reward_exceeds_ceiling":
      // The limit is per minute, so a short video's own limit is much lower than
      // the figure in the setting; the structured fields let the console word it
      // in the author's language.
      return new BadRequestException({
        code: "reward_exceeds_ceiling",
        message: rewardCeilingMessage(error),
        maxPoints: error.maxPoints,
        durationSeconds: error.durationSeconds,
        hasBonus: error.hasBonus,
      });
    case "accuracy_bonus_too_high":
      return new BadRequestException({
        code: "accuracy_bonus_too_high",
        message: "the accuracy bonus cannot exceed 40% of the base reward",
      });
    case "budget_below_one_completion":
      return new BadRequestException({
        code: error.type,
        message: "the total budget must cover at least one completion (reward plus bonus)",
      });
    case "daily_cap_below_one_completion":
      return new BadRequestException({
        code: error.type,
        message: "the daily cap must cover at least one completion (reward plus bonus)",
      });
    case "daily_cap_above_budget":
      return new BadRequestException({
        code: error.type,
        message: "the daily cap cannot be more than the total budget",
      });
    case "open_viewing_requires_all_ages":
      return new BadRequestException({
        code: "open_viewing_requires_all_ages",
        message: "Open Viewing may only be enabled for an all_ages campaign (F8)",
      });
    case "unknown_district":
      return new BadRequestException({
        code: "unknown_district",
        message: `Pick districts from the list: ${error.postcodes.join(", ")} ${error.postcodes.length === 1 ? "is" : "are"} not on it.`,
      });
    case "invalid_ad_format":
      return new BadRequestException({
        code: "invalid_ad_format",
        message: adFormatReasonText(error.reason),
      });
    case "quick_too_long":
      return new BadRequestException({
        code: "quick_too_long",
        message: "A Short must be 60 seconds or less.",
      });
    case "not_kyb_verified":
      return new ForbiddenException({
        code: "not_kyb_verified",
        message:
          "this business's KYB has not been verified yet — submission is refused until it is",
      });
    case "creative_blocked":
      return new BadRequestException({
        code: "creative_blocked",
        message: "The title or synopsis breaks the content rules. Change it and submit again.",
      });
    case "campaign_not_ready":
      return new BadRequestException({
        code: "campaign_not_ready",
        message: error.message,
        missing: error.missing,
        questionsNeeded: error.questionsNeeded,
        questionsHave: error.questionsHave,
      });
    case "illegal_transition":
      return new BadRequestException({ code: "illegal_transition", message: error.reason });
    case "ledger_refused":
      return new BadRequestException({ code: error.code, message: error.message });
    case "persistence_failed":
      logger.error(error.cause);
      return new ServiceUnavailableException({
        code: "persistence_unavailable",
        message: "the request could not be completed",
      });
    default: {
      const unreachable: never = error;
      return new ServiceUnavailableException({
        code: "unknown_error",
        message: String(unreachable),
      });
    }
  }
}

function adFormatReasonText(
  reason: "view_time" | "audio_length" | "open_viewing_video_only" | "not_long_form",
): string {
  switch (reason) {
    case "view_time":
      return "An image must stay in view for 5 to 60 seconds before the questions.";
    case "audio_length":
      return "An audio ad is 10 seconds to 5 minutes long.";
    case "open_viewing_video_only":
      return "Open Viewing is only for video ads.";
    case "not_long_form":
      return "An image or audio ad is a regular campaign, not a Short.";
  }
}
