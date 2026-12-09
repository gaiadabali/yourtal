import {
  businessCompetitionEntryListSchema,
  businessCompetitionEntrySchema,
  competitionAuditRowSchema,
  competitionAuditSchema,
  competitionDrawSchema,
  competitionPermitSchema,
  createCompetitionSchema,
  memberCompetitionListSchema,
  memberCompetitionSchema,
  setCompetitionPermitSchema,
  studioCompetitionListSchema,
  studioCompetitionSchema,
} from "../competition/competition";
import { competitionEntryFormSchema } from "../competition/competition-entry";
import {
  memberGodDrawSchema,
  staffCompetitionListSchema,
  staffCompetitionSchema,
} from "../competition/god-draw";
import {
  acceptOfferSchema,
  memberTenderListSchema,
  memberTenderSchema,
  openTenderListSchema,
  openTenderSchema,
  placeTenderBidSchema,
  postTenderSchema,
  tenderAwardListSchema,
  tenderAwardSchema,
  tenderOfferSchema,
} from "../tender/tender";
import { libraryMatchSchema, librarySearchResultSchema } from "../library/library-search";
import type { ContractComponent } from "./schema-registry";

/** Competitions, the tender and the discount library's search (docs/16 AB, 2026-12-07). */
export const OFFERS_CONTRACT_COMPONENTS: readonly ContractComponent[] = [
  {
    id: "CreateCompetition",
    schema: createCompetitionSchema,
    description:
      "A business's new competition: prize, open and close, terms, and the jurisdiction whose permit it runs under.",
    crossFieldRules: ["closesAt is after opensAt.", "A competition runs for at most a year."],
  },
  {
    id: "CompetitionDraw",
    schema: competitionDrawSchema,
    description:
      "A recorded draw: the revealed seed, the digest of the ordered entries and the winner's index. Anyone can recompute it.",
    crossFieldRules: [],
  },
  {
    id: "MemberCompetition",
    schema: memberCompetitionSchema,
    description:
      "A competition as a member sees it, with whether they entered and, once drawn, whether they won.",
    crossFieldRules: [],
  },
  {
    id: "MemberCompetitionList",
    schema: memberCompetitionListSchema,
    description: "Competitions open to the member, or the member's own entries.",
    crossFieldRules: [],
  },
  {
    id: "BusinessCompetitionEntry",
    schema: businessCompetitionEntrySchema,
    description:
      "One entry as the business sees it: the avatar's name and really issued handles, never the person.",
    crossFieldRules: [],
  },
  {
    id: "BusinessCompetitionEntryList",
    schema: businessCompetitionEntryListSchema,
    description: "A competition's entries, as avatars.",
    crossFieldRules: [],
  },
  {
    id: "StudioCompetition",
    schema: studioCompetitionSchema,
    description:
      "A competition as the business that runs it sees it, with its draw and winning avatar.",
    crossFieldRules: [],
  },
  {
    id: "StudioCompetitionList",
    schema: studioCompetitionListSchema,
    description: "A business's competitions, and whether and how it may run them here.",
    crossFieldRules: [],
  },
  {
    id: "CompetitionAuditRow",
    schema: competitionAuditRowSchema,
    description:
      "One step of a competition's audit trail. Actor refs are ids, never names or contacts.",
    crossFieldRules: [],
  },
  {
    id: "CompetitionAudit",
    schema: competitionAuditSchema,
    description:
      "GOD's audit view of one competition: the competition, its draw and every recorded step.",
    crossFieldRules: [],
  },
  {
    id: "SetCompetitionPermit",
    schema: setCompetitionPermitSchema,
    description:
      "An admin records or revokes a business's competition permit for one jurisdiction.",
    crossFieldRules: ["A granted permit needs its permit number (permitRef)."],
  },
  {
    id: "CompetitionPermit",
    schema: competitionPermitSchema,
    description: "A business's competition permit for one jurisdiction, as stored.",
    crossFieldRules: [],
  },
  {
    id: "CompetitionEntryForm",
    schema: competitionEntryFormSchema,
    description:
      "The entry form, filled from the member's avatar; phone and P.O. Box show only as issued.",
    crossFieldRules: [],
  },
  {
    id: "StaffCompetition",
    schema: staffCompetitionSchema,
    description:
      "A competition as GOD's staff console lists it: the business's view plus whose it is.",
    crossFieldRules: [],
  },
  {
    id: "StaffCompetitionList",
    schema: staffCompetitionListSchema,
    description: "Every competition for GOD's audit, and whether GOD's draw is switched on.",
    crossFieldRules: [],
  },
  {
    id: "MemberGodDraw",
    schema: memberGodDrawSchema,
    description:
      "Where a member stands with GOD's draw: entered, not yet, no draw, or why not. `simulated` while it runs without a permit.",
    crossFieldRules: [],
  },
  {
    id: "PostTender",
    schema: postTenderSchema,
    description:
      "A purchase a member puts up for offers. Open 3 days unless set otherwise, at most 14.",
    crossFieldRules: ["budgetMaxMinor is at least budgetMinMinor."],
  },
  {
    id: "TenderOffer",
    schema: tenderOfferSchema,
    description: "One offer on a member's tender: the bidding business's name and its offer only.",
    crossFieldRules: [],
  },
  {
    id: "TenderAward",
    schema: tenderAwardSchema,
    description:
      "The simulated voucher an accepted offer becomes, at the offer's price. No payment moves.",
    crossFieldRules: [],
  },
  {
    id: "MemberTender",
    schema: memberTenderSchema,
    description:
      "A member's tender with its offers (lowest price first) and, once accepted, the voucher.",
    crossFieldRules: [],
  },
  {
    id: "MemberTenderList",
    schema: memberTenderListSchema,
    description: "The member's own tenders.",
    crossFieldRules: [],
  },
  {
    id: "TenderAwardList",
    schema: tenderAwardListSchema,
    description: "The simulated vouchers a member won through tenders.",
    crossFieldRules: [],
  },
  {
    id: "AcceptOffer",
    schema: acceptOfferSchema,
    description: "The offer a member accepts on their tender.",
    crossFieldRules: [],
  },
  {
    id: "OpenTender",
    schema: openTenderSchema,
    description:
      "A tender as a bidding business sees it: the purchase and its own offer, never who posted it.",
    crossFieldRules: [],
  },
  {
    id: "OpenTenderList",
    schema: openTenderListSchema,
    description: "Open tenders in the business's region, and ones it bid on recently.",
    crossFieldRules: [],
  },
  {
    id: "PlaceTenderBid",
    schema: placeTenderBidSchema,
    description: "A business's one offer on a tender: price, a short note and how long it stands.",
    crossFieldRules: [],
  },
  {
    id: "LibraryMatch",
    schema: libraryMatchSchema,
    description:
      "One coupon matching a purchase-intent search: worth first, then points price, area and relevance.",
    crossFieldRules: [],
  },
  {
    id: "LibrarySearchResult",
    schema: librarySearchResultSchema,
    description:
      "Coupons that fit what the member is about to buy, ranked by relevance, area and points price.",
    crossFieldRules: [],
  },
];
