import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Query,
} from "@nestjs/common";
import { sql } from "drizzle-orm";
import { GOD_GROUP_NOTICE } from "@yourtal/consent/god-group-notice";
import type { AudienceEstimate } from "@yourtal/contracts/profile/api";
import { OCCUPATION_CODES, SPEND_CATEGORY_CODES } from "@yourtal/contracts/profile/levels";
import type { Region } from "@yourtal/contracts/region";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../shared/idempotency/idempotent.decorator";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import { CAMPAIGN_DB } from "../campaign/campaign.module";
import { PROFILE_REPOSITORY, type ProfileRepository } from "./persistence/profile.repository";
import { GOD_POLICY_VERSION_ID, ProfileLevelService } from "./profile-level.service";

export interface ProfileTargets {
  readonly occupations: readonly string[];
  readonly spendCategories: readonly string[];
  readonly districts: readonly string[];
}

/**
 * The k-anonymity floor on a hand-picked audience: a reach below the
 * region's `profile_levels.minReach` (never below 10) is reported as "below
 * the floor" with no number, and a campaign targeting it cannot be submitted.
 */
@Injectable()
export class AudienceReach {
  constructor(
    @Inject(PROFILE_REPOSITORY) private readonly profiles: ProfileRepository,
    private readonly levels: ProfileLevelService,
  ) {}

  async estimate(region: Region, targets: ProfileTargets): Promise<AudienceEstimate> {
    const floor = (await this.levels.setting(region)).minReach;
    const reach = await this.profiles.reach({
      region,
      occupations: targets.occupations,
      spendCategories: targets.spendCategories,
      districts: targets.districts,
      policyVersionId: GOD_POLICY_VERSION_ID,
      noticeVersion: GOD_GROUP_NOTICE.version,
    });
    return reach < floor
      ? { reach: null, belowFloor: true, floor }
      : { reach, belowFloor: false, floor };
  }
}

function listOf(raw: unknown, allowed: readonly string[], name: string): string[] {
  if (raw === undefined || raw === "") return [];
  if (typeof raw !== "string") throw new BadRequestException(`${name} is a comma-separated list.`);
  const codes = [
    ...new Set(
      raw
        .split(",")
        .map((code) => code.trim())
        .filter(Boolean),
    ),
  ];
  const unknown = codes.filter((code) => !allowed.includes(code));
  if (unknown.length > 0) throw new BadRequestException(`Unknown ${name}: ${unknown.join(", ")}`);
  return codes;
}

/** `GET /api/{tenantId}/studio/audience-estimate?occupations=&spend=&districts=`. */
@Controller("api/:tenantId/studio/audience-estimate")
export class AudienceEstimateController {
  constructor(
    @Inject(CAMPAIGN_DB) private readonly db: AppDb,
    private readonly reach: AudienceReach,
  ) {}

  @Authorize({ kind: "campaign", action: "view" })
  @NotValueMoving("A read: a count of reachable members, or below the floor.")
  @Get()
  async estimate(
    @Param("tenantId") tenantId: string,
    @Query("occupations") occupations: unknown,
    @Query("spend") spend: unknown,
    @Query("districts") districts: unknown,
  ): Promise<AudienceEstimate> {
    const rows = await this.db.execute<{ region: Region }>(
      sql`SELECT region FROM business.business_accounts WHERE id::text = ${tenantId}`,
    );
    const region = rows.rows[0]?.region;
    if (region === undefined) throw new NotFoundException("No such business.");
    const postcodes =
      typeof districts === "string" && districts !== ""
        ? districts
            .split(",")
            .map((code) => code.trim())
            .filter((code) => /^[0-9]{4,5}$/.test(code))
        : [];
    return this.reach.estimate(region, {
      occupations: listOf(occupations, OCCUPATION_CODES, "occupations"),
      spendCategories: listOf(spend, SPEND_CATEGORY_CODES, "spend"),
      districts: postcodes,
    });
  }
}
