import {
  BadRequestException,
  Controller,
  ConflictException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  avatarInboxQuerySchema,
  type AvatarInboxForwardResult,
  type AvatarInboxItem,
  type AvatarInboxPage,
} from "@yourtal/contracts/avatar/avatar-inbox";
import type { Principal } from "@yourtal/authz/principal";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { InvalidInboxCursorError } from "./avatar-inbox.cursor";
import { AvatarInboxService } from "./avatar-inbox.service";
import { AVATAR_INBOX_ENABLED } from "./avatar-inbox.tokens";

class InboxQueryDto extends createZodDto(avatarInboxQuerySchema) {}

const UUID = new ParseUUIDPipe({ version: "4", errorHttpStatusCode: 404 });
const NOT_FOUND = { code: "item_not_found", message: "No such item in your inbox." };

/**
 * WP4-T2: the texts and post that reached the signed-in member's avatar. Always the caller's own
 * items (the id in the path is never trusted: another member's id is a plain 404). Adults only, as
 * the avatar's contacts are: the `me` policy's adult rule is the gate. Off (AVATAR_INBOX): GET
 * answers `available: false`, the POSTs answer 409 `feature_off`.
 */
@Controller("api/me/avatar/inbox")
export class AvatarInboxController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly inbox: AvatarInboxService,
    @Inject(AVATAR_INBOX_ENABLED) private readonly enabled: boolean,
  ) {}

  @Authorize({ kind: "me", action: "view_avatar_inbox" })
  @NotValueMoving("A read of the caller's own inbox.")
  @RateLimit({ routeId: "avatar.inbox.list", identity: { max: 60, windowSeconds: 60 } })
  @Get()
  async list(
    @Req() request: FastifyRequest,
    @Query() query: InboxQueryDto,
  ): Promise<AvatarInboxPage> {
    if (!this.enabled) return { available: false, items: [], nextCursor: null, unread: 0 };
    const principal = await this.principals.resolve(request);
    try {
      return await this.inbox.list(principal.id, query.cursor);
    } catch (error) {
      if (error instanceof InvalidInboxCursorError) {
        throw new BadRequestException({ code: "invalid_cursor", message: "Start from the top." });
      }
      throw error;
    }
  }

  @Authorize({ kind: "me", action: "update_avatar_inbox" })
  @NotValueMoving("Marks the caller's own item read; reading again answers the same item.")
  @RateLimit({ routeId: "avatar.inbox.read", identity: { max: 120, windowSeconds: 60 } })
  @HttpCode(200)
  @Post(":id/read")
  async read(
    @Req() request: FastifyRequest,
    @Param("id", UUID) id: string,
  ): Promise<AvatarInboxItem> {
    const principal = await this.writer(request);
    const item = await this.inbox.markRead(principal.id, id);
    if (item === null) throw new NotFoundException(NOT_FOUND);
    return item;
  }

  @Authorize({ kind: "me", action: "update_avatar_inbox" })
  @NotValueMoving("Hides the caller's own item; discarding again changes nothing.")
  @RateLimit({ routeId: "avatar.inbox.discard", identity: { max: 60, windowSeconds: 60 } })
  @HttpCode(204)
  @Post(":id/discard")
  async discard(@Req() request: FastifyRequest, @Param("id", UUID) id: string): Promise<void> {
    const principal = await this.writer(request);
    if (!(await this.inbox.discard(principal.id, id))) throw new NotFoundException(NOT_FOUND);
  }

  @Authorize({ kind: "me", action: "update_avatar_inbox" })
  @NotValueMoving(
    "Asks for the caller's own post to be forwarded; a demo item changes nothing and a repeat answers the same.",
  )
  @RateLimit({ routeId: "avatar.inbox.forward", identity: { max: 20, windowSeconds: 60 } })
  @HttpCode(200)
  @Post(":id/forward")
  async forward(
    @Req() request: FastifyRequest,
    @Param("id", UUID) id: string,
  ): Promise<AvatarInboxForwardResult> {
    const principal = await this.writer(request);
    const result = await this.inbox.forward(principal.id, id);
    if (result === null) throw new NotFoundException(NOT_FOUND);
    return result;
  }

  /** The change routes: the switch first (409), then the caller. */
  private async writer(request: FastifyRequest): Promise<Principal> {
    if (!this.enabled) {
      throw new ConflictException({
        code: "feature_off",
        message: "The avatar inbox is not available yet.",
      });
    }
    return this.principals.resolve(request);
  }
}
