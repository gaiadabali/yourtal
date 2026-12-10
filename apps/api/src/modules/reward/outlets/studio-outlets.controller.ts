import {
  BadRequestException,
  ConflictException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from "@nestjs/common";
import { createZodDto } from "nestjs-zod";
import { isKnownPostcode } from "@yourtal/contracts/areas/data";
import {
  createStudioOutletSchema,
  updateStudioOutletSchema,
  type StudioOutlet,
  type StudioOutletList,
} from "@yourtal/contracts/reward/studio-outlet";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { PARTNER_OUTLETS } from "../reward.tokens";
import { StudioOutlets, type StudioOutletError } from "./studio-outlets";

class CreateStudioOutletDto extends createZodDto(createStudioOutletSchema) {}
class UpdateStudioOutletDto extends createZodDto(updateStudioOutletSchema) {}

const MESSAGES: Readonly<Record<string, string>> = {
  feature_off: "Partner outlets are not available yet.",
  region_not_supported: "Partner outlets are only available to Australian businesses.",
  name_taken: "You already have an outlet with that name.",
  outlet_not_found: "No such outlet for this business.",
};

function refusal(code: StudioOutletError | "feature_off") {
  const message = MESSAGES[code] ?? "Refused.";
  return code === "outlet_not_found"
    ? new NotFoundException({ code, message })
    : new ConflictException({ code, message });
}

function checkDistrict(district: string | undefined): void {
  if (district !== undefined && !isKnownPostcode("AU", district)) {
    throw new BadRequestException({
      code: "invalid_district",
      message: "Pick the district from the area list.",
    });
  }
}

/**
 * WP2-T2: Studio's partner outlets. The business is the `:tenantId` the guard has matched to the
 * caller's membership; owner and admin only (`partner_outlet.yaml`). Behind PARTNER_OUTLETS: off,
 * the list answers `available: false` and the writes answer 409 `feature_off`.
 */
@Controller("api/:tenantId/studio/outlets")
export class StudioOutletsController {
  private readonly outlets: StudioOutlets;

  constructor(
    @Inject(CAMPAIGN_DB) db: AppDb,
    @Inject(PARTNER_OUTLETS) private readonly enabled: boolean,
  ) {
    this.outlets = new StudioOutlets(db);
  }

  @NotValueMoving("A read.")
  @Authorize({ kind: "partner_outlet", action: "view" })
  @Get()
  async list(@Param("tenantId") tenantId: string): Promise<StudioOutletList> {
    if (!this.enabled) return { available: false, outlets: [] };
    const result = await this.outlets.list(tenantId);
    if (typeof result === "string") throw refusal(result);
    return { available: true, outlets: result };
  }

  @NotValueMoving(
    "The name is unique per business, so a repeated create answers name_taken and never adds a second outlet.",
  )
  @Authorize({ kind: "partner_outlet", action: "create" })
  @Post()
  async create(
    @Param("tenantId") tenantId: string,
    @Body() body: CreateStudioOutletDto,
  ): Promise<StudioOutlet> {
    if (!this.enabled) throw refusal("feature_off");
    checkDistrict(body.district);
    const result = await this.outlets.create(tenantId, body);
    if (typeof result === "string") throw refusal(result);
    return result;
  }

  @NotValueMoving("A patch that repeats the same fields ends at the same row.")
  @Authorize({ kind: "partner_outlet", action: "edit" })
  @HttpCode(200)
  @Patch(":outletId")
  async update(
    @Param("tenantId") tenantId: string,
    @Param("outletId", new ParseUUIDPipe({ version: "4", errorHttpStatusCode: 404 }))
    outletId: string,
    @Body() body: UpdateStudioOutletDto,
  ): Promise<StudioOutlet> {
    if (!this.enabled) throw refusal("feature_off");
    checkDistrict(body.district);
    const result = await this.outlets.update(tenantId, outletId, body);
    if (typeof result === "string") throw refusal(result);
    return result;
  }
}
