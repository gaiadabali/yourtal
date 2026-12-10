import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { createZodDto } from "nestjs-zod";
import * as z from "zod";
import {
  studioHandoverTabSchema,
  type StudioHandover,
  type StudioHandoverList,
} from "@yourtal/contracts/reward/holding-handover";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { AVATAR_INBOX_ENABLED } from "../../avatar/inbox/avatar-inbox.tokens";
import { AVATAR_MESSAGES_ENABLED } from "../../avatar/messages/avatar-messages.tokens";
import { REWARD_HANDOVERS } from "../reward.tokens";
import { handoverRefusal, unwrapHandover } from "./handover-http";
import { STUDIO_HANDOVERS } from "./handover.providers";
import type { StudioHandovers } from "./studio-handovers";

class StudioHandoverQueryDto extends createZodDto(
  z.object({ tab: studioHandoverTabSchema.default("to_send") }),
) {}

/**
 * WP3-T5: the business's queue of post and email claims, and marking one sent. The business is
 * the `:tenantId` the guard has already matched to the caller's membership, and every query is
 * keyed on it: another business's holding is a 404, never a leak. Run with the campaign
 * capabilities (view to read the queue, edit to mark sent): fulfilment belongs to the people who
 * run the business's rewards, and no new role is made for it.
 */
@Controller("api/:tenantId/studio/handovers")
export class StudioHandoversController {
  constructor(
    @Inject(STUDIO_HANDOVERS) private readonly handovers: StudioHandovers,
    @Inject(REWARD_HANDOVERS) private readonly enabled: boolean,
    @Inject(AVATAR_INBOX_ENABLED) private readonly inboxOn: boolean,
    @Inject(AVATAR_MESSAGES_ENABLED) private readonly messagesOn: boolean,
  ) {}

  @Authorize({ kind: "campaign", action: "view" })
  @Get()
  async list(
    @Param("tenantId") tenantId: string,
    @Query() query: StudioHandoverQueryDto,
  ): Promise<StudioHandoverList> {
    // Hides "Message avatar" while either switch behind the send route is off.
    const messagesAvailable = this.inboxOn && this.messagesOn;
    if (!this.enabled) return { available: false, messagesAvailable, handovers: [] };
    return {
      available: true,
      messagesAvailable,
      handovers: await this.handovers.list(tenantId, query.tab),
    };
  }

  @NotValueMoving("Marking a claim sent is one-way; marking it again answers the same row.")
  @Authorize({ kind: "campaign", action: "edit" })
  @HttpCode(200)
  @Post(":holdingId/sent")
  async sent(
    @Param("tenantId") tenantId: string,
    @Param("holdingId", new ParseUUIDPipe({ version: "4", errorHttpStatusCode: 404 }))
    holdingId: string,
  ): Promise<StudioHandover> {
    if (!this.enabled) throw handoverRefusal("feature_off");
    return unwrapHandover(await this.handovers.markSent(tenantId, holdingId));
  }
}
