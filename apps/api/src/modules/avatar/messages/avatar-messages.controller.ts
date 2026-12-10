import {
  Body,
  ConflictException,
  Controller,
  HttpException,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  sendAvatarMessageSchema,
  type AvatarMessageErrorCode,
  type AvatarMessageSent,
} from "@yourtal/contracts/avatar/avatar-inbox";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { AVATAR_INBOX_ENABLED } from "../inbox/avatar-inbox.tokens";
import { AvatarMessageError, AvatarMessages } from "./avatar-messages.service";
import { AVATAR_MESSAGES_ENABLED } from "./avatar-messages.tokens";

class SendAvatarMessageDto extends createZodDto(sendAvatarMessageSchema) {}

const MESSAGES: Readonly<Record<AvatarMessageErrorCode, string>> = {
  feature_off: "Messaging an avatar is not available yet.",
  target_not_found: "No such entry, claim or prize for this business.",
  avatar_unreachable: "This avatar cannot be reached that way.",
  message_already_sent_today: "You already sent a message about this today.",
  business_daily_limit: "Your business has reached its daily limit of messages to avatars.",
};

/** One status per code: 404, 429 for the daily limit, and 409 for everything else. */
function refusal(code: AvatarMessageErrorCode): HttpException {
  const body = { code, message: MESSAGES[code] };
  if (code === "target_not_found") return new NotFoundException(body);
  if (code === "business_daily_limit") return new HttpException(body, HttpStatus.TOO_MANY_REQUESTS);
  return new ConflictException(body);
}

/**
 * WP4-T6: a business messages the avatar behind one of its entries, claims or prizes (OD-11,
 * transactional only). Authorized like the Studio handover routes, with the campaign `edit`
 * capability: whoever runs a business's competitions and rewards may write to the people in them,
 * and no new role is made for it. The business is the `:tenantId` the guard has matched to the
 * caller's membership; every lookup is keyed on it, so another business's target is a plain 404.
 */
@Controller("api/:tenantId/studio/avatar-messages")
export class AvatarMessagesController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly messages: AvatarMessages,
    @Inject(AVATAR_MESSAGES_ENABLED) private readonly messagesOn: boolean,
    @Inject(AVATAR_INBOX_ENABLED) private readonly inboxOn: boolean,
  ) {}

  @Authorize({ kind: "campaign", action: "edit" })
  @NotValueMoving(
    "Sends one message to an avatar; no money or points move, and a second message about the same target the same day is refused by the database.",
  )
  @RateLimit({ routeId: "studio.avatar-messages.send", identity: { max: 60, windowSeconds: 60 } })
  @Post()
  async send(
    @Req() request: FastifyRequest,
    @Param("tenantId") tenantId: string,
    @Body() body: SendAvatarMessageDto,
  ): Promise<AvatarMessageSent> {
    // A message lands in the inbox or the mailbox, so both switches must be on.
    if (!this.messagesOn || !this.inboxOn) throw refusal("feature_off");
    const actor = await this.principals.resolve(request);
    try {
      return await this.messages.send(tenantId, actor.id, body);
    } catch (error) {
      if (error instanceof AvatarMessageError) throw refusal(error.code);
      throw error;
    }
  }
}
