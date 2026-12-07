import { Inject, Injectable } from "@nestjs/common";
import { latestPerPurpose } from "@yourtal/consent/consent-record";
import { GOD_GROUP_NOTICE, godPolicyVersionId, isInGod } from "@yourtal/consent/god-group-notice";
import type { ProcessingPurpose } from "@yourtal/consent/purpose";
import { ageBandFrom, ageYearsFrom } from "@yourtal/jurisdiction/age";
import type { ConsentedSource, MyProfile } from "@yourtal/contracts/profile/api";
import {
  parseProfileLevelsSetting,
  profileLevelOf,
  upliftBpsFor,
  type ProfileAttributeKind,
  type ProfileLevel,
  type ProfileLevelsSetting,
  type ProfileSource,
} from "@yourtal/contracts/profile/levels";
import type { Region } from "@yourtal/contracts/region";
import { REGION_SETTINGS_READER } from "../../shared/settings/region-settings-reader";
import type { RegionSettingsReader } from "../../shared/settings/region-settings-reader";
import { GOD_CONSENT_REPOSITORY } from "../identity/persistence/god-consent.repository";
import type { GodConsentRepository } from "../identity/persistence/god-consent.repository";
import { CONSENT_RECORD_REPOSITORY } from "../me/persistence/consent-record.repository";
import type { ConsentRecordRepository } from "../me/persistence/consent-record.repository";
import { PROFILE_REPOSITORY, type ProfileRepository } from "./persistence/profile.repository";

export const PROFILE_LEVELS_SETTING_KEY = "profile_levels";

/** Each member-facing source: its consent purpose, its level, its kind and who may fill it. */
export const SOURCE_PLAN: Readonly<
  Record<
    ConsentedSource,
    {
      purpose: ProcessingPurpose;
      level: 2 | 3 | 4;
      kind: ProfileAttributeKind;
      from: readonly ProfileSource[];
    }
  >
> = {
  occupation: {
    purpose: "profile_occupation",
    level: 2,
    kind: "occupation",
    from: ["self", "ftr"],
  },
  spending: { purpose: "profile_spending", level: 3, kind: "spend_category", from: ["snapapps"] },
  inbox: {
    purpose: "profile_inbox_interests",
    level: 4,
    kind: "inbox_interest",
    from: ["spambank"],
  },
};

/** The partner's source, as the member's switch it hangs on. */
export const SWITCH_OF_SOURCE: Readonly<Record<"ftr" | "snapapps" | "spambank", ConsentedSource>> =
  {
    ftr: "occupation",
    snapapps: "spending",
    spambank: "inbox",
  };

export const GOD_POLICY_VERSION_ID = godPolicyVersionId(
  GOD_GROUP_NOTICE.id,
  GOD_GROUP_NOTICE.version,
);

export type ProfileRefusal = "teen_not_profiled" | "god_consent_required" | "source_off";

export function isAdult(dateOfBirth: string, now: Date = new Date()): boolean {
  return ageBandFrom(ageYearsFrom(dateOfBirth, now)) === "adult";
}

/**
 * The levelled profile (owner 2026-12-07): a member's level, the uplift it
 * earns, and the per-source consents behind it. A source counts only while
 * its consent stands against the current GOD notice and the member is an
 * adult in GOD; a teen is level 1 whatever is stored.
 */
@Injectable()
export class ProfileLevelService {
  constructor(
    @Inject(PROFILE_REPOSITORY) private readonly profiles: ProfileRepository,
    @Inject(CONSENT_RECORD_REPOSITORY) private readonly consents: ConsentRecordRepository,
    @Inject(GOD_CONSENT_REPOSITORY) private readonly god: GodConsentRepository,
    @Inject(REGION_SETTINGS_READER) private readonly settings: RegionSettingsReader,
  ) {}

  async setting(region: Region): Promise<ProfileLevelsSetting> {
    return parseProfileLevelsSetting(
      await this.settings.getSetting(region, PROFILE_LEVELS_SETTING_KEY),
    );
  }

  /** Which sources this member has switched on, against the current GOD notice. */
  async enabledSources(userId: string): Promise<ReadonlySet<ConsentedSource>> {
    const latest = latestPerPurpose(await this.consents.listForUser(userId));
    const enabled = new Set<ConsentedSource>();
    for (const [source, plan] of Object.entries(SOURCE_PLAN) as [
      ConsentedSource,
      (typeof SOURCE_PLAN)[ConsentedSource],
    ][]) {
      for (const record of latest.values()) {
        if (
          record.purpose === plan.purpose &&
          record.state === "granted" &&
          record.policyVersionId === GOD_POLICY_VERSION_ID
        ) {
          enabled.add(source);
        }
      }
    }
    return enabled;
  }

  async inGod(userId: string): Promise<boolean> {
    return isInGod(await this.god.current(userId), "adult");
  }

  /** The level and uplift a session started now would freeze. */
  async levelFor(
    userId: string,
    region: Region,
    dateOfBirth: string,
  ): Promise<{ level: ProfileLevel; upliftBps: number }> {
    if (!isAdult(dateOfBirth)) return { level: 1, upliftBps: 0 };
    const [setting, view] = await Promise.all([
      this.setting(region),
      this.levelInputs(userId, false),
    ]);
    const level = profileLevelOf(view);
    return { level, upliftBps: upliftBpsFor(level, setting) };
  }

  async view(userId: string, region: Region, dateOfBirth: string): Promise<MyProfile> {
    const setting = await this.setting(region);
    const levelUpliftBps = setting.enabled ? setting.upliftBps : { "2": 0, "3": 0, "4": 0 };
    if (!isAdult(dateOfBirth)) {
      return {
        eligible: false,
        level: 1,
        upliftBps: 0,
        levelUpliftBps,
        hasInterestsOrDistrict: await this.profiles.hasInterestsOrDistrict(userId),
        inGod: false,
        sources: [],
      };
    }
    const inputs = await this.levelInputs(userId, false);
    const level = profileLevelOf(inputs);
    const rows = await this.profiles.attributesFor(userId);
    return {
      eligible: true,
      level,
      upliftBps: upliftBpsFor(level, setting),
      levelUpliftBps,
      hasInterestsOrDistrict: inputs.hasInterestsOrDistrict,
      inGod: inputs.inGod,
      sources: (Object.keys(SOURCE_PLAN) as ConsentedSource[]).map((source) => {
        const plan = SOURCE_PLAN[source];
        const enabled = inputs.enabled.has(source);
        const held = enabled ? rows.filter((row) => row.kind === plan.kind) : [];
        return {
          source,
          level: plan.level,
          enabled,
          codes: [...new Set(held.map((row) => row.code))],
          from: [...new Set(held.map((row) => row.source))],
        };
      }),
    };
  }

  /** Turns a source on (consent) or off (withdraw, and delete what it held). */
  async setSource(
    member: { userId: string; region: Region; dateOfBirth: string },
    source: ConsentedSource,
    enabled: boolean,
  ): Promise<ProfileRefusal | null> {
    if (enabled) {
      if (!isAdult(member.dateOfBirth)) return "teen_not_profiled";
      if (!(await this.inGod(member.userId))) return "god_consent_required";
    }
    await this.consents.append({
      userId: member.userId,
      purpose: SOURCE_PLAN[source].purpose,
      jurisdiction: member.region,
      policyVersionId: GOD_POLICY_VERSION_ID,
      state: enabled ? "granted" : "withdrawn",
      recordedAt: new Date().toISOString(),
      source: "settings_toggle",
    });
    if (!enabled) await this.profiles.deleteSource(member.userId, SOURCE_PLAN[source].from);
    return null;
  }

  /** The member's own occupation answer; needs the occupation source on. */
  async setOccupation(
    member: { userId: string; region: Region; dateOfBirth: string },
    occupation: string | null,
  ): Promise<ProfileRefusal | null> {
    if (!isAdult(member.dateOfBirth)) return "teen_not_profiled";
    if (!(await this.enabledSources(member.userId)).has("occupation")) return "source_off";
    await this.profiles.replace(
      member,
      "self",
      "occupation",
      occupation === null ? [] : [occupation],
    );
    return null;
  }

  private async levelInputs(
    userId: string,
    isTeen: boolean,
  ): Promise<{
    isTeen: boolean;
    hasInterestsOrDistrict: boolean;
    inGod: boolean;
    enabled: ReadonlySet<ConsentedSource>;
    kinds: ReadonlySet<ProfileAttributeKind>;
  }> {
    const [hasInterestsOrDistrict, inGod, enabled, rows] = await Promise.all([
      this.profiles.hasInterestsOrDistrict(userId),
      this.inGod(userId),
      this.enabledSources(userId),
      this.profiles.attributesFor(userId),
    ]);
    const kinds = new Set<ProfileAttributeKind>();
    if (inGod) {
      for (const source of enabled) {
        const plan = SOURCE_PLAN[source];
        if (rows.some((row) => row.kind === plan.kind)) kinds.add(plan.kind);
      }
    }
    return { isTeen, hasInterestsOrDistrict, inGod, enabled, kinds };
  }
}
