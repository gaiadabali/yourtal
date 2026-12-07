/**
 * The levelled profile (Ben's idea, owner 2026-12-07): the deeper a member's
 * profile, the better the offers and the higher the pay. Adults only; a teen
 * is never profiled and stays at level 1 with no uplift.
 *
 * - L1: interests and district (declared in Me, already built).
 * - L2: occupation and work (declared in Me, or sent by Free Tax Returns).
 * - L3: spending and shopping, as categories only (sent by SnapApps from receipts).
 * - L4: inbox interests, as categories only (sent by SpamBank; never mail content).
 *
 * Levels are cumulative: L3 needs L2, L4 needs L3. Every attribute is an
 * aggregated category code from the closed lists below, never a free-text
 * value, a store name, an amount or a message. Dependency-free, so client
 * code can use it without pulling in Zod.
 */

export const PROFILE_LEVELS = [1, 2, 3, 4] as const;
export type ProfileLevel = (typeof PROFILE_LEVELS)[number];

/** Where an attribute came from. `self` is the member's own answer in Me. */
export const PROFILE_SOURCES = ["self", "ftr", "snapapps", "spambank"] as const;
export type ProfileSource = (typeof PROFILE_SOURCES)[number];

export const PROFILE_ATTRIBUTE_KINDS = ["occupation", "spend_category", "inbox_interest"] as const;
export type ProfileAttributeKind = (typeof PROFILE_ATTRIBUTE_KINDS)[number];

/** The level each kind of attribute fills. */
export const LEVEL_OF_KIND: Readonly<Record<ProfileAttributeKind, 2 | 3 | 4>> = {
  occupation: 2,
  spend_category: 3,
  inbox_interest: 4,
};

/**
 * ANZSCO major groups plus the not-in-work states: broad on purpose, so an
 * occupation never narrows a group to a handful of people.
 */
export const OCCUPATION_CODES = [
  "managers",
  "professionals",
  "technicians_trades",
  "community_personal_service",
  "clerical_admin",
  "sales",
  "machinery_operators_drivers",
  "labourers",
  "self_employed",
  "student",
  "retired",
  "home_duties",
  "looking_for_work",
] as const;
export type OccupationCode = (typeof OCCUPATION_CODES)[number];

/**
 * Spending categories from receipts. Health, pharmacy, alcohol, tobacco and
 * gambling are left out on purpose: each implies something sensitive.
 */
export const SPEND_CATEGORY_CODES = [
  "groceries",
  "dining_out",
  "takeaway_delivery",
  "fuel_transport",
  "household_utilities",
  "clothing_fashion",
  "electronics",
  "home_garden",
  "travel",
  "entertainment",
  "kids_family",
  "pets",
  "education",
  "personal_care",
  "sport_fitness",
  "auto",
] as const;
export type SpendCategoryCode = (typeof SPEND_CATEGORY_CODES)[number];

/** Inbox interest categories: the kind of sender, never what a message said. */
export const INBOX_INTEREST_CODES = [
  "retail_offers",
  "travel_deals",
  "food_delivery",
  "tech_gadgets",
  "entertainment_events",
  "sport",
  "fashion",
  "home_living",
  "auto",
  "education_courses",
  "parenting",
  "pets",
] as const;
export type InboxInterestCode = (typeof INBOX_INTEREST_CODES)[number];

export const CODES_OF_KIND: Readonly<Record<ProfileAttributeKind, readonly string[]>> = {
  occupation: OCCUPATION_CODES,
  spend_category: SPEND_CATEGORY_CODES,
  inbox_interest: INBOX_INTEREST_CODES,
};

/** Which kinds each source may send. `self` answers the occupation question only. */
export const KINDS_OF_SOURCE: Readonly<Record<ProfileSource, readonly ProfileAttributeKind[]>> = {
  self: ["occupation"],
  ftr: ["occupation"],
  snapapps: ["spend_category"],
  spambank: ["inbox_interest"],
};

/** At most this many codes of one kind per source: the top categories, not a history. */
export const MAX_CODES_PER_KIND = 6;

export function isCodeOfKind(kind: ProfileAttributeKind, code: string): boolean {
  return CODES_OF_KIND[kind].includes(code);
}

export interface LevelInputs {
  readonly isTeen: boolean;
  /** L1: the member declared at least one interest, or a district. */
  readonly hasInterestsOrDistrict: boolean;
  readonly kinds: ReadonlySet<ProfileAttributeKind>;
}

/**
 * The member's level. A teen is level 1 whatever is stored; a gap stops the
 * climb (spending with no occupation is still level 1 or the level below it).
 */
export function profileLevelOf(inputs: LevelInputs): ProfileLevel {
  if (inputs.isTeen || !inputs.hasInterestsOrDistrict) return 1;
  if (!inputs.kinds.has("occupation")) return 1;
  if (!inputs.kinds.has("spend_category")) return 2;
  if (!inputs.kinds.has("inbox_interest")) return 3;
  return 4;
}

/**
 * The region's `profile_levels` setting (F12: a config value, never a code
 * constant). Uplift is in basis points of the campaign reward: 1000 = +10%.
 */
export interface ProfileLevelsSetting {
  readonly enabled: boolean;
  readonly upliftBps: { readonly "2": number; readonly "3": number; readonly "4": number };
  /** The k-anonymity floor for a targeted audience: fewer reachable members than this is never shown or published. */
  readonly minReach: number;
}

/** The seeded default, used when the setting is missing or malformed. Uplift off. */
export const PROFILE_LEVELS_FALLBACK: ProfileLevelsSetting = {
  enabled: false,
  upliftBps: { "2": 0, "3": 0, "4": 0 },
  minReach: 10,
};

/** The ledger refuses anything above this (services/ledger reward.MaxUpliftBps). */
export const MAX_UPLIFT_BPS = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses a stored setting, falling back field by field to "off". */
export function parseProfileLevelsSetting(raw: unknown): ProfileLevelsSetting {
  if (!isRecord(raw)) return PROFILE_LEVELS_FALLBACK;
  const value = raw;
  const uplift: Record<string, unknown> = isRecord(value["upliftBps"]) ? value["upliftBps"] : {};
  const bps = (key: "2" | "3" | "4"): number => {
    const n = uplift[key];
    return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_UPLIFT_BPS ? n : 0;
  };
  const minReach = value["minReach"];
  return {
    enabled: value["enabled"] === true,
    upliftBps: { "2": bps("2"), "3": bps("3"), "4": bps("4") },
    // Never below the business-report floor of 10, whatever the setting says.
    minReach:
      typeof minReach === "number" && Number.isInteger(minReach) ? Math.max(10, minReach) : 10,
  };
}

/** The uplift a level earns under a setting; level 1, and a disabled setting, earn none. */
export function upliftBpsFor(level: ProfileLevel, setting: ProfileLevelsSetting): number {
  if (!setting.enabled || level === 1) return 0;
  const key = level === 2 ? "2" : level === 3 ? "3" : "4";
  return setting.upliftBps[key];
}
