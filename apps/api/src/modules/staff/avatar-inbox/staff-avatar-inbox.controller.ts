import {
  Body,
  ConflictException,
  Controller,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  staffAvatarInboxSimulateSchema,
  type StaffAvatarInboxSimulated,
} from "@yourtal/contracts/avatar/avatar-inbox";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { AvatarService } from "../../avatar/avatar.service";
import { AVATAR_CONTACT_PROVIDER } from "../../avatar/contacts/avatar-contact-provider";
import type { AvatarContactProvider } from "../../avatar/contacts/avatar-contact-provider";
import { AvatarInboxService } from "../../avatar/inbox/avatar-inbox.service";
import { AVATAR_INBOX_ENABLED } from "../../avatar/inbox/avatar-inbox.tokens";
import { StaffAction, setStaffAuditContext } from "../staff-action.decorator";

class SimulateInboxDto extends createZodDto(staffAvatarInboxSimulateSchema) {}

const refuse = (code: string, message: string) => new ConflictException({ code, message });

/**
 * WP4-T4: support and ops write a demo text or piece of post into a member's avatar inbox, the
 * stand-in for a vendor's inbound route. Audited. The member's number, box and email are never in
 * the answer or the audit row: staff name the member by id and get back only the new item's id.
 */
@Controller("api/staff/avatar-inbox")
export class StaffAvatarInboxController {
  constructor(
    private readonly avatars: AvatarService,
    private readonly inbox: AvatarInboxService,
    @Inject(AVATAR_CONTACT_PROVIDER) private readonly provider: AvatarContactProvider,
    @Inject(AVATAR_INBOX_ENABLED) private readonly enabled: boolean,
  ) {}

  @StaffAction("avatar_inbox.simulate")
  @Authorize({ kind: "avatar_inbox", action: "simulate", idFrom: () => "self" })
  @NotValueMoving("Writes one demo inbox item; no money, points or real message moves.")
  @RateLimit({ routeId: "staff.avatar-inbox.simulate", identity: { max: 30, windowSeconds: 60 } })
  @HttpCode(200)
  @Post("simulate")
  async simulate(
    @Req() request: FastifyRequest,
    @Body() body: SimulateInboxDto,
  ): Promise<StaffAvatarInboxSimulated> {
    setStaffAuditContext(request, {
      targetKind: "avatar",
      targetId: body.userId,
      detail: { channel: body.channel },
    });
    if (!this.enabled) throw refuse("feature_off", "The avatar inbox is switched off.");
    if (this.provider.id === "off") {
      throw refuse(
        "contacts_off",
        "Avatar contacts are switched off, so there is no inbox to fill.",
      );
    }
    // A real vendor's messages come from the vendor's own inbound route, never from this tool.
    if (!this.provider.simulated) {
      throw refuse("contacts_not_demo", "Demo items can only be written while contacts are demo.");
    }
    const avatar = await this.avatars.find(body.userId);
    if (avatar === null) {
      throw new NotFoundException({
        code: "avatar_not_found",
        message: "This member has no avatar.",
      });
    }
    setStaffAuditContext(request, { region: avatar.region });
    const inbound = await this.provider.receiveInbound({
      userId: avatar.userId,
      region: avatar.region,
      channel: body.channel,
      senderLabel: body.senderLabel,
      subject: body.subject,
      body: body.body,
    });
    if (!inbound.ok) throw refuse("contacts_off", "This provider cannot take inbound messages.");
    const { item } = await this.inbox.create({
      userId: avatar.userId,
      region: avatar.region,
      channel: inbound.draft.channel,
      senderLabel: inbound.draft.senderLabel,
      subject: inbound.draft.subject,
      body: inbound.draft.body,
      simulated: inbound.draft.simulated,
      source: "staff_tool",
    });
    setStaffAuditContext(request, { detail: { channel: body.channel, itemId: item.id } });
    return { id: item.id, simulated: true, createdAt: item.createdAt };
  }
}
