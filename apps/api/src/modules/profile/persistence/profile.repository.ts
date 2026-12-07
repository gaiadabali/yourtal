import { sql } from "drizzle-orm";
import type { Region } from "@yourtal/contracts/region";
import type { ProfileAttributeKind, ProfileSource } from "@yourtal/contracts/profile/levels";
import type { AppDb } from "../../../shared/persistence/drizzle-client";

/** The levelled profile's rows (migration 20261207130000_profile_levels.sql). */
export interface ProfileAttributeRow {
  readonly source: ProfileSource;
  readonly kind: ProfileAttributeKind;
  readonly code: string;
}

export interface PartnerProfileSource {
  readonly source: "ftr" | "snapapps" | "spambank";
  readonly oidcSector: string | null;
}

export interface ResolvedMember {
  readonly userId: string;
  readonly region: Region;
  readonly dateOfBirth: string;
}

export interface IntakeRecord {
  readonly outcome: "stored" | "consent_required";
  readonly codeCount: number;
}

export interface ReachQuery {
  readonly region: Region;
  readonly occupations: readonly string[];
  readonly spendCategories: readonly string[];
  readonly districts: readonly string[];
  /** The GOD notice's current consent version id (`<notice>@<version>`). */
  readonly policyVersionId: string;
  readonly noticeVersion: string;
}

export interface ProfileRepository {
  attributesFor(userId: string): Promise<ProfileAttributeRow[]>;
  /** Replaces one source's codes of one kind, in one transaction. */
  replace(
    member: { userId: string; region: Region },
    source: ProfileSource,
    kind: ProfileAttributeKind,
    codes: readonly string[],
  ): Promise<void>;
  deleteSource(userId: string, sources: readonly ProfileSource[]): Promise<number>;
  hasInterestsOrDistrict(userId: string): Promise<boolean>;
  partnerSource(partnerId: string): Promise<PartnerProfileSource | null>;
  memberBySubject(sector: string, sub: string): Promise<ResolvedMember | null>;
  memberByLink(
    partnerId: string,
    linkId: string,
  ): Promise<(ResolvedMember & { revoked: boolean }) | null>;
  findIntake(partnerId: string, intakeRef: string): Promise<IntakeRecord | null>;
  /** False when another request already recorded this reference (a race), which is then answered as a duplicate. */
  recordIntake(input: {
    partnerId: string;
    intakeRef: string;
    userId: string;
    region: Region;
    outcome: IntakeRecord["outcome"];
    codeCount: number;
  }): Promise<boolean>;
  /** Adults in GOD with the matching sources turned on and matching codes. */
  reach(query: ReachQuery): Promise<number>;
  /** The codes this viewer may be targeted on: consented sources only. */
  targetableCodes(
    userId: string,
    policyVersionId: string,
    noticeVersion: string,
  ): Promise<{ occupations: ReadonlySet<string>; spendCategories: ReadonlySet<string> }>;
  /** Each campaign's deeper-profile targets and participation channel. */
  campaignTargets(campaignIds: readonly string[]): Promise<Map<string, CampaignProfileTargets>>;
}

export interface CampaignProfileTargets {
  readonly occupations: readonly string[];
  readonly spendCategories: readonly string[];
  readonly channel: string;
}

export const PROFILE_REPOSITORY = Symbol("PROFILE_REPOSITORY");

/** The latest decision per profile purpose, granted against the GOD notice's version. */
const GRANTED = sql`
  SELECT DISTINCT ON (c.user_id, c.purpose) c.user_id, c.purpose, c.state, c.policy_version_id
    FROM identity.consent_record c
   WHERE c.purpose IN ('profile_occupation', 'profile_spending', 'profile_inbox_interests')
   ORDER BY c.user_id, c.purpose, c.recorded_at DESC, c.id DESC`;

export class DrizzleProfileRepository implements ProfileRepository {
  constructor(private readonly db: AppDb) {}

  async attributesFor(userId: string): Promise<ProfileAttributeRow[]> {
    const result = await this.db.execute<{ source: string; kind: string; code: string }>(sql`
      SELECT source, kind, code FROM identity.profile_attribute
       WHERE user_id = ${userId} ORDER BY kind, source, code`);
    return result.rows.map((row) => ({
      source: row.source as ProfileSource,
      kind: row.kind as ProfileAttributeKind,
      code: row.code,
    }));
  }

  async replace(
    member: { userId: string; region: Region },
    source: ProfileSource,
    kind: ProfileAttributeKind,
    codes: readonly string[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`
        DELETE FROM identity.profile_attribute
         WHERE user_id = ${member.userId} AND source = ${source} AND kind = ${kind}`);
      for (const code of new Set(codes)) {
        await tx.execute(sql`
          INSERT INTO identity.profile_attribute (user_id, region, source, kind, code)
          VALUES (${member.userId}, ${member.region}, ${source}, ${kind}, ${code})`);
      }
    });
  }

  async deleteSource(userId: string, sources: readonly ProfileSource[]): Promise<number> {
    if (sources.length === 0) return 0;
    const result = await this.db.execute(sql`
      DELETE FROM identity.profile_attribute
       WHERE user_id = ${userId} AND source IN (${sql.join(
         sources.map((source) => sql`${source}`),
         sql`, `,
       )})`);
    return result.rowCount ?? 0;
  }

  async hasInterestsOrDistrict(userId: string): Promise<boolean> {
    const result = await this.db.execute<{ yes: boolean }>(sql`
      SELECT (EXISTS (SELECT 1 FROM me.interest WHERE user_id = ${userId})
           OR EXISTS (SELECT 1 FROM me.viewer_area WHERE user_id = ${userId})) AS yes`);
    return result.rows[0]?.yes === true;
  }

  async partnerSource(partnerId: string): Promise<PartnerProfileSource | null> {
    const result = await this.db.execute<{ source: string; oidc_sector: string | null }>(sql`
      SELECT source, oidc_sector FROM platform.partner_profile_source WHERE partner_id = ${partnerId}`);
    const row = result.rows[0];
    if (row === undefined) return null;
    return { source: row.source as PartnerProfileSource["source"], oidcSector: row.oidc_sector };
  }

  async memberBySubject(sector: string, sub: string): Promise<ResolvedMember | null> {
    const result = await this.db.execute<{ user_id: string; region: Region; dob: string }>(sql`
      SELECT p.user_id, p.region, p.date_of_birth::text AS dob
        FROM oidc.subject s JOIN identity.user_profile p ON p.user_id = s.user_id
       WHERE s.sector = ${sector} AND s.sub = ${sub}`);
    const row = result.rows[0];
    return row === undefined
      ? null
      : { userId: row.user_id, region: row.region, dateOfBirth: row.dob };
  }

  async memberByLink(
    partnerId: string,
    linkId: string,
  ): Promise<(ResolvedMember & { revoked: boolean }) | null> {
    const result = await this.db.execute<{
      user_id: string;
      region: Region;
      dob: string;
      revoked: boolean;
    }>(sql`
      SELECT l.user_id, l.region, p.date_of_birth::text AS dob, (l.revoked_at IS NOT NULL) AS revoked
        FROM platform.partner_link l JOIN identity.user_profile p ON p.user_id = l.user_id
       WHERE l.id = ${linkId} AND l.partner_id = ${partnerId}`);
    const row = result.rows[0];
    return row === undefined
      ? null
      : { userId: row.user_id, region: row.region, dateOfBirth: row.dob, revoked: row.revoked };
  }

  async findIntake(partnerId: string, intakeRef: string): Promise<IntakeRecord | null> {
    const result = await this.db.execute<{ outcome: IntakeRecord["outcome"]; code_count: number }>(
      sql`SELECT outcome, code_count FROM identity.profile_intake
           WHERE partner_id = ${partnerId} AND intake_ref = ${intakeRef}`,
    );
    const row = result.rows[0];
    return row === undefined ? null : { outcome: row.outcome, codeCount: row.code_count };
  }

  async recordIntake(input: {
    partnerId: string;
    intakeRef: string;
    userId: string;
    region: Region;
    outcome: IntakeRecord["outcome"];
    codeCount: number;
  }): Promise<boolean> {
    const result = await this.db.execute(sql`
      INSERT INTO identity.profile_intake (partner_id, intake_ref, user_id, region, outcome, code_count)
      VALUES (${input.partnerId}, ${input.intakeRef}, ${input.userId}, ${input.region},
              ${input.outcome}, ${input.codeCount})
      ON CONFLICT (partner_id, intake_ref) DO NOTHING`);
    return (result.rowCount ?? 0) === 1;
  }

  async reach(query: ReachQuery): Promise<number> {
    const occupations = sql.join(
      query.occupations.map((code) => sql`${code}`),
      sql`, `,
    );
    const spend = sql.join(
      query.spendCategories.map((code) => sql`${code}`),
      sql`, `,
    );
    const districts = sql.join(
      query.districts.map((code) => sql`${code}`),
      sql`, `,
    );
    const result = await this.db.execute<{ n: string }>(sql`
      WITH granted AS (${GRANTED})
      SELECT count(*) AS n
        FROM identity.user_profile p
        JOIN identity.god_group_consent_status g
          ON g.user_id = p.user_id AND g.decision = 'accepted' AND g.track = 'adult'
         AND g.notice_version = ${query.noticeVersion}
       WHERE p.region = ${query.region}
         AND p.date_of_birth <= (now() - interval '18 years')::date
         ${
           query.occupations.length === 0
             ? sql``
             : sql`AND EXISTS (SELECT 1 FROM identity.profile_attribute a
                      JOIN granted c ON c.user_id = a.user_id AND c.purpose = 'profile_occupation'
                       AND c.state = 'granted' AND c.policy_version_id = ${query.policyVersionId}
                     WHERE a.user_id = p.user_id AND a.kind = 'occupation' AND a.code IN (${occupations}))`
         }
         ${
           query.spendCategories.length === 0
             ? sql``
             : sql`AND EXISTS (SELECT 1 FROM identity.profile_attribute a
                      JOIN granted c ON c.user_id = a.user_id AND c.purpose = 'profile_spending'
                       AND c.state = 'granted' AND c.policy_version_id = ${query.policyVersionId}
                     WHERE a.user_id = p.user_id AND a.kind = 'spend_category' AND a.code IN (${spend}))`
         }
         ${
           query.districts.length === 0
             ? sql``
             : sql`AND EXISTS (SELECT 1 FROM me.viewer_area v
                     WHERE v.user_id = p.user_id AND v.postcode IN (${districts}))`
         }`);
    return Number(result.rows[0]?.n ?? 0);
  }

  async targetableCodes(
    userId: string,
    policyVersionId: string,
    noticeVersion: string,
  ): Promise<{ occupations: ReadonlySet<string>; spendCategories: ReadonlySet<string> }> {
    const result = await this.db.execute<{ kind: string; code: string }>(sql`
      WITH granted AS (${GRANTED})
      SELECT a.kind, a.code FROM identity.profile_attribute a
        JOIN granted c ON c.user_id = a.user_id AND c.state = 'granted'
         AND c.policy_version_id = ${policyVersionId}
         AND c.purpose = CASE a.kind WHEN 'occupation' THEN 'profile_occupation'
                                     WHEN 'spend_category' THEN 'profile_spending'
                                     ELSE 'profile_inbox_interests' END
       WHERE a.user_id = ${userId} AND a.kind IN ('occupation', 'spend_category')
         AND EXISTS (SELECT 1 FROM identity.god_group_consent_status g
                      WHERE g.user_id = a.user_id AND g.decision = 'accepted' AND g.track = 'adult'
                        AND g.notice_version = ${noticeVersion})`);
    const occupations = new Set<string>();
    const spendCategories = new Set<string>();
    for (const row of result.rows) {
      (row.kind === "occupation" ? occupations : spendCategories).add(row.code);
    }
    return { occupations, spendCategories };
  }

  async campaignTargets(
    campaignIds: readonly string[],
  ): Promise<Map<string, CampaignProfileTargets>> {
    if (campaignIds.length === 0) return new Map();
    const result = await this.db.execute<{
      id: string;
      occupations: string[] | null;
      spend: string[] | null;
      channel: string;
    }>(sql`
      SELECT id::text AS id, target_occupations AS occupations, target_spend_categories AS spend,
             participation_channel AS channel
        FROM campaign.campaigns
       WHERE id::text IN (${sql.join(
         campaignIds.map((id) => sql`${id}`),
         sql`, `,
       )})`);
    return new Map(
      result.rows.map((row) => [
        row.id,
        {
          occupations: row.occupations ?? [],
          spendCategories: row.spend ?? [],
          channel: row.channel,
        },
      ]),
    );
  }
}
