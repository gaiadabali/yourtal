import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { createCodeBatchSchema, type CodeBatch } from "@yourtal/contracts/profile/api";
import { displayCode } from "@yourtal/contracts/participation";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { Idempotent, NotValueMoving } from "../../shared/idempotency/idempotent.decorator";
import { CAMPAIGN_DRAFT_REPOSITORY } from "../studio/persistence/campaign-draft.repository";
import type { CampaignDraftRepository } from "../studio/persistence/campaign-draft.repository";
import {
  PARTICIPATION_REPOSITORY,
  type ParticipationRepository,
} from "./persistence/participation.repository";
import { csvCell, hashCode, newCode, PARTICIPATION_CODE_KEY } from "./participation-codes";

const RETENTION_MS = 24 * 60 * 60 * 1000;

function campaignIdOf(request: { params: unknown }): string {
  const params = request.params;
  if (typeof params !== "object" || params === null) return "";
  const value: unknown = Reflect.get(params, "campaignId");
  return typeof value === "string" ? value : "";
}

/**
 * Studio's participation codes (owner 2026-12-07): batches for a campaign
 * that runs off-line (print, mail, text, events, sampling, TV and radio).
 * One-use codes for things handed out one per person; one shared code for
 * things said or printed to everyone, used once per member. The plain codes
 * leave the system once, in the CSV export.
 */
@Controller("api/:tenantId/studio/campaigns/:campaignId")
export class ParticipationCodesController {
  constructor(
    @Inject(CAMPAIGN_DRAFT_REPOSITORY) private readonly drafts: CampaignDraftRepository,
    @Inject(PARTICIPATION_REPOSITORY) private readonly codes: ParticipationRepository,
    @Inject(PARTICIPATION_CODE_KEY) private readonly key: Buffer,
  ) {}

  @Idempotent({ retentionMs: RETENTION_MS })
  @Authorize({ kind: "campaign", action: "edit", idFrom: (request) => campaignIdOf(request) })
  @Post("participation-codes")
  async create(
    @Param("tenantId") tenantId: string,
    @Param("campaignId") campaignId: string,
    @Body() body: unknown,
  ): Promise<CodeBatch> {
    const parsed = createCodeBatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: "validation_failed", message: parsed.error.message });
    }
    const input = parsed.data;
    if (input.kind === "per_member" && input.count !== 1) {
      throw new BadRequestException({
        code: "per_member_is_one_code",
        message: "A shared code batch holds exactly one code.",
      });
    }
    const draft = await this.drafts.findById(tenantId, campaignId);
    if (draft === null) throw new NotFoundException("No such campaign.");
    const codes = Array.from({ length: input.count }, () => {
      const plain = newCode();
      return { plain, hash: hashCode(this.key, plain) };
    });
    const batchId = await this.codes.createBatch({
      campaignId,
      region: draft.region,
      channel: input.channel,
      kind: input.kind,
      label: input.label,
      medium: input.medium,
      createdBy: tenantId,
      codes,
    });
    const batch = (await this.codes.listBatches(campaignId)).find((one) => one.id === batchId);
    if (batch === undefined) throw new NotFoundException("The batch could not be read back.");
    return batch;
  }

  @Authorize({ kind: "campaign", action: "view", idFrom: (request) => campaignIdOf(request) })
  @NotValueMoving("A read of the campaign's code batches and redemption counts.")
  @Get("participation-codes")
  async list(
    @Param("tenantId") tenantId: string,
    @Param("campaignId") campaignId: string,
  ): Promise<{ batches: CodeBatch[] }> {
    if ((await this.drafts.findById(tenantId, campaignId)) === null) {
      throw new NotFoundException("No such campaign.");
    }
    return { batches: await this.codes.listBatches(campaignId) };
  }

  @NotValueMoving(
    "Works once: a repeat finds the batch exported and answers 409, never the codes again.",
  )
  @Authorize({ kind: "campaign", action: "edit", idFrom: (request) => campaignIdOf(request) })
  @Post("participation-codes/:batchId/export")
  @HttpCode(HttpStatus.OK)
  async export(
    @Param("tenantId") tenantId: string,
    @Param("campaignId") campaignId: string,
    @Param("batchId") batchId: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<string> {
    if ((await this.drafts.findById(tenantId, campaignId)) === null) {
      throw new NotFoundException("No such campaign.");
    }
    const exported = await this.codes.exportBatch(campaignId, batchId);
    if (exported === null) throw new NotFoundException("No such batch.");
    if (exported === "exported") {
      throw new ConflictException({
        code: "already_exported",
        message: "These codes were already exported; make a new batch.",
      });
    }
    reply.header("content-type", "text/csv; charset=utf-8");
    reply.header("content-disposition", `attachment; filename="codes-${batchId}.csv"`);
    const lines = ["code,channel,kind,label"];
    for (const code of exported.codes) {
      lines.push(
        [displayCode(code), exported.channel, exported.kind, exported.label].map(csvCell).join(","),
      );
    }
    return `${lines.join("\n")}\n`;
  }

  @NotValueMoving("Voiding an already-voided redemption changes nothing.")
  @Authorize({ kind: "campaign", action: "edit", idFrom: (request) => campaignIdOf(request) })
  @Post("participation-redemptions/:redemptionId/void")
  @HttpCode(HttpStatus.OK)
  async void(
    @Param("tenantId") tenantId: string,
    @Param("campaignId") campaignId: string,
    @Param("redemptionId") redemptionId: string,
  ): Promise<{ state: "voided" }> {
    if ((await this.drafts.findById(tenantId, campaignId)) === null) {
      throw new NotFoundException("No such campaign.");
    }
    const result = await this.codes.voidRedemption(campaignId, redemptionId);
    if (result === "not_found") throw new NotFoundException("No such redemption.");
    if (result === "completed") {
      throw new ConflictException({
        code: "already_completed",
        message: "This participation was already rewarded.",
      });
    }
    return { state: "voided" };
  }
}
