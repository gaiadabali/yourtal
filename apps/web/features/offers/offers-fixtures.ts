import type { MinorUnits, Points } from "@yourtal/contracts/money";
import type {
  MemberCompetition,
  StudioCompetition,
  StudioCompetitionList,
  BusinessCompetitionEntry,
} from "@yourtal/contracts/competition/competition";
import type { CompetitionEntryForm } from "@yourtal/contracts/competition/competition-entry";
import type { LibrarySearchResult } from "@yourtal/contracts/library/library-search";
import type {
  MemberTender,
  OpenTender,
  OpenTenderList,
  TenderAward,
} from "@yourtal/contracts/tender/tender";

/**
 * Fixture data for the `/lab/offers` pages (the rendered axe gate) and the unit tests. No API:
 * a fixed "now" keeps every render, and every screenshot, the same.
 */
export const OFFERS_NOW_MS = Date.parse("2026-12-07T04:00:00.000Z");

/** Fixture amounts are written as plain numbers; the contract brands them. */
export const minor = (n: number) => n as MinorUnits;
const pts = (n: number) => n as Points;

const hex = (c: string) => c.repeat(64);
const day = (n: number) => new Date(OFFERS_NOW_MS + n * 86_400_000).toISOString();

export const OPEN_COMPETITION: MemberCompetition = {
  competitionId: "5b0f4a58-4c52-4a41-8f64-0a1f6d0d3c01",
  businessName: "Kopi Kemang",
  region: "AU",
  promoter: "business",
  mode: "staging_simulation",
  title: "Summer coffee giveaway",
  prizeTitle: "A month of free coffee",
  prizeDescription: "One flat white a day for 30 days at any Kopi Kemang counter.",
  terms:
    "Open to adults in Australia. One entry each. The winner is drawn from the entries received before the close, using the seed committed when the competition was created.",
  opensAt: day(-2),
  closesAt: day(5),
  state: "open",
  seedCommitment: hex("a1"),
  entered: false,
  enteredAt: null,
  won: null,
  draw: null,
};

export const ENTERED_COMPETITION: MemberCompetition = {
  ...OPEN_COMPETITION,
  competitionId: "5b0f4a58-4c52-4a41-8f64-0a1f6d0d3c02",
  title: "Surf lesson draw",
  prizeTitle: "Two surf lessons",
  businessName: "Wave School",
  entered: true,
  enteredAt: day(-1),
};

export const WON_COMPETITION: MemberCompetition = {
  ...OPEN_COMPETITION,
  competitionId: "5b0f4a58-4c52-4a41-8f64-0a1f6d0d3c03",
  title: "Autumn dinner draw",
  prizeTitle: "Dinner for two",
  businessName: "Bistro Laut",
  mode: "permitted",
  opensAt: day(-20),
  closesAt: day(-10),
  state: "drawn",
  entered: true,
  enteredAt: day(-15),
  won: true,
  draw: {
    algorithm: "hmac-sha256(seed, competitionId:entriesDigest) mod n, v1",
    seed: hex("b2"),
    entriesDigest: hex("c3"),
    entryCount: 128,
    winnerIndex: 41,
    drawnAt: day(-9),
  },
};

export const LOST_COMPETITION: MemberCompetition = {
  ...WON_COMPETITION,
  competitionId: "5b0f4a58-4c52-4a41-8f64-0a1f6d0d3c04",
  title: "Spring spa draw",
  prizeTitle: "A spa afternoon",
  businessName: "Lotus Spa",
  won: false,
};

export const ENTRY_FORM_SIMULATED: CompetitionEntryForm = {
  competitionId: OPEN_COMPETITION.competitionId,
  avatarName: "Brave Otter",
  email: { state: "issued", value: "braveotter@yourtal.gaiada.com", simulated: false },
  phone: { state: "issued", value: "+61491570110", simulated: true },
  poBox: { state: "issued", value: "PO Box 4821, Sydney NSW 2001", simulated: true },
  contactVia: "avatar_contacts",
  canEnter: true,
  blockedReason: null,
};

export const ENTRY_FORM_EMAIL_ONLY: CompetitionEntryForm = {
  ...ENTRY_FORM_SIMULATED,
  phone: { state: "not_issued" },
  poBox: { state: "not_issued" },
  contactVia: "avatar_email",
};

const ENTRY = (n: number, name: string): BusinessCompetitionEntry => ({
  entryId: `7c1e0000-0000-4000-8000-00000000000${String(n)}`,
  avatarName: name,
  avatarEmail: `${name.replace(" ", "").toLowerCase()}@yourtal.gaiada.com`,
  avatarPhone: null,
  avatarPoBox: null,
  contactVia: n % 2 === 0 ? "avatar_email" : "avatar_contacts",
  enteredAt: day(-1),
});
export const STUDIO_ENTRIES: BusinessCompetitionEntry[] = [
  ENTRY(1, "Brave Otter"),
  ENTRY(2, "Quiet Heron"),
  ENTRY(3, "Swift Koala"),
];

const STUDIO_OPEN: StudioCompetition = {
  competitionId: OPEN_COMPETITION.competitionId,
  region: "AU",
  jurisdiction: "NSW",
  promoter: "business",
  mode: "staging_simulation",
  title: OPEN_COMPETITION.title,
  prizeTitle: OPEN_COMPETITION.prizeTitle,
  prizeDescription: OPEN_COMPETITION.prizeDescription,
  prizeValidDays: 30,
  prizeHandoverMethods: ["counter"],
  terms: OPEN_COMPETITION.terms,
  opensAt: OPEN_COMPETITION.opensAt,
  closesAt: OPEN_COMPETITION.closesAt,
  state: "open",
  seedCommitment: OPEN_COMPETITION.seedCommitment,
  entryCount: 3,
  draw: null,
  winner: null,
};
const STUDIO_CLOSED: StudioCompetition = {
  ...STUDIO_OPEN,
  competitionId: "5b0f4a58-4c52-4a41-8f64-0a1f6d0d3c05",
  title: "Winter special",
  prizeTitle: "Brunch for four",
  opensAt: day(-30),
  closesAt: day(-1),
  entryCount: 3,
};
const STUDIO_DRAWN: StudioCompetition = {
  ...STUDIO_CLOSED,
  competitionId: "5b0f4a58-4c52-4a41-8f64-0a1f6d0d3c06",
  title: "Autumn dinner draw",
  prizeTitle: "Dinner for two",
  state: "drawn",
  draw: WON_COMPETITION.draw,
  winner: STUDIO_ENTRIES[1] ?? null,
};

export const STUDIO_COMPETITIONS: StudioCompetitionList = {
  competitions: [STUDIO_OPEN, STUDIO_CLOSED, STUDIO_DRAWN],
  availability: {
    mode: "staging_simulation",
    permittedJurisdictions: [],
    handoversAvailable: false,
    messagesAvailable: false,
  },
};
export const STUDIO_COMPETITIONS_NO_PERMIT: StudioCompetitionList = {
  competitions: [],
  availability: {
    mode: null,
    permittedJurisdictions: [],
    handoversAvailable: false,
    messagesAvailable: false,
  },
};

export const AU_JURISDICTIONS = ["NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT", "NT"] as const;

const OFFER = (
  n: number,
  businessName: string,
  price: number,
  note: string,
): MemberTender["offers"][number] => ({
  bidId: `9d2f0000-0000-4000-8000-00000000000${String(n)}`,
  businessName,
  priceMinor: minor(price),
  note,
  validUntil: day(10),
  state: "active",
});

export const OPEN_TENDER: MemberTender = {
  tenderId: "3a7c1100-0000-4000-8000-000000000001",
  region: "AU",
  title: "Running shoes, size 10",
  category: "sport_outdoors",
  currency: "AUD",
  budgetMinMinor: minor(8000),
  budgetMaxMinor: minor(15000),
  district: "Bondi",
  closesAt: day(2),
  state: "open",
  createdAt: day(-1),
  offers: [
    OFFER(1, "Stride Sports", 9900, "Last season's model, boxed."),
    OFFER(2, "Bondi Runners", 11500, ""),
    OFFER(3, "Peak Outdoors", 13900, "Includes a free fitting."),
  ],
  award: null,
};

export const TENDER_AWARD: TenderAward = {
  awardId: "4e8d2200-0000-4000-8000-000000000001",
  title: "Running shoes, size 10",
  businessName: "Stride Sports",
  currency: "AUD",
  faceValueMinor: minor(9900),
  code: "TND-7QK4-M2XF",
  state: "ready",
  simulated: true,
  expiresAt: day(30),
};

export const ACCEPTED_TENDER: MemberTender = {
  ...OPEN_TENDER,
  tenderId: "3a7c1100-0000-4000-8000-000000000002",
  state: "accepted",
  offers: OPEN_TENDER.offers.map((offer, index) => ({
    ...offer,
    state: index === 0 ? ("won" as const) : ("lost" as const),
  })),
  award: TENDER_AWARD,
};

export const OPEN_TENDERS_FOR_BUSINESS: OpenTenderList = {
  tenders: [
    {
      tenderId: OPEN_TENDER.tenderId,
      title: OPEN_TENDER.title,
      category: "sport_outdoors",
      currency: "AUD",
      budgetMinMinor: minor(8000),
      budgetMaxMinor: minor(15000),
      district: "Bondi",
      closesAt: day(2),
      offerCount: 3,
      myBid: null,
      open: true,
    } satisfies OpenTender,
    {
      tenderId: "3a7c1100-0000-4000-8000-000000000003",
      title: "Haircut and colour",
      category: "health_beauty",
      currency: "AUD",
      budgetMinMinor: minor(12000),
      budgetMaxMinor: minor(20000),
      district: null,
      closesAt: day(1),
      offerCount: 1,
      myBid: {
        bidId: "9d2f0000-0000-4000-8000-000000000009",
        priceMinor: minor(15500),
        note: "Includes a blow dry.",
        validUntil: day(14),
        state: "active",
        commissionMinor: minor(0),
      },
      open: true,
    } satisfies OpenTender,
  ],
};

export const LIBRARY_RESULT: LibrarySearchResult = {
  region: "AU",
  query: "running shoes",
  matches: [
    {
      listingId: "6f1a0000-0000-4000-8000-000000000001",
      title: "$50 off running shoes",
      merchantName: "Stride Sports",
      category: "retail",
      imageUrl: null,
      currency: "AUD",
      faceValueMinor: minor(5000),
      pricePoints: pts(2500),
      inYourArea: true,
      relevance: 0.92,
      matchedBy: "words",
    },
    {
      listingId: "6f1a0000-0000-4000-8000-000000000002",
      title: "Sports store gift voucher",
      merchantName: "Peak Outdoors",
      category: "retail",
      imageUrl: null,
      currency: "AUD",
      faceValueMinor: minor(10000),
      pricePoints: pts(6000),
      inYourArea: false,
      relevance: 0.55,
      matchedBy: "category",
    },
  ],
};
