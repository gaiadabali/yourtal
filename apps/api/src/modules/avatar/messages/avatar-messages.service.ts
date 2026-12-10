import type {
  AvatarMessageErrorCode,
  AvatarMessageSent,
  SendAvatarMessage,
} from "@yourtal/contracts/avatar/avatar-inbox";
import type { AvatarService } from "../avatar.service";
import { isSimulatedContactProvider } from "../avatar.service";
import type { AvatarInboxService } from "../inbox/avatar-inbox.service";
import type { AvatarMailer } from "../mail/avatar-mailer";
import type { AvatarMessageStore } from "./avatar-messages.store";

export class AvatarMessageError extends Error {
  constructor(readonly code: AvatarMessageErrorCode) {
    super(code);
  }
}

export interface AvatarMessageDeps {
  readonly store: AvatarMessageStore;
  readonly avatars: Pick<AvatarService, "find" | "emailOf">;
  readonly inbox: Pick<AvatarInboxService, "create">;
  readonly mailer: Pick<AvatarMailer, "send">;
}

/**
 * WP4-T6 (OD-11): a business messages the avatar behind one of ITS OWN entries, claims or prizes.
 * The member is resolved here from the target and never leaves this class: the answer carries no
 * user id, address, number or box. Transactional only (the target must exist), one message per
 * target per day, 200 per business per day, and every message is recorded in
 * `identity.avatar_message`. A message that cannot be delivered is not left on record.
 */
export class AvatarMessages {
  constructor(private readonly deps: AvatarMessageDeps) {}

  async send(
    businessId: string,
    actorId: string,
    input: SendAvatarMessage,
  ): Promise<AvatarMessageSent> {
    const { store, avatars, inbox, mailer } = this.deps;
    // Another business's target and a missing one are the same answer.
    const target = await store.resolveTarget(businessId, input.target);
    if (target === null) throw new AvatarMessageError("target_not_found");

    // Reachable before anything is recorded: the slot must exist for this channel.
    const avatar = await avatars.find(target.userId);
    const reachable =
      avatar !== null &&
      (input.channel === "email"
        ? (await avatars.emailOf(target.userId)) !== null
        : (input.channel === "text" ? avatar.phone : avatar.poBox) !== null);
    if (avatar === null || !reachable) throw new AvatarMessageError("avatar_unreachable");

    const reserved = await store.reserve({
      businessId,
      target,
      channel: input.channel,
      subject: input.subject,
      body: input.body,
      sentBy: actorId,
    });
    if (!reserved.ok) {
      throw new AvatarMessageError(
        reserved.reason === "already_sent_today" ? "message_already_sent_today" : reserved.reason,
      );
    }

    const businessName = await store.businessName(businessId);
    const dedupeKey = `avatar-message:${reserved.id}`;
    let demo = false;
    try {
      if (input.channel === "email") {
        const sent = await mailer.send({
          userId: target.userId,
          region: target.region,
          businessName,
          subject: input.subject,
          body: input.body,
          dedupeKey,
          category: "avatar_message",
        });
        if (!sent) throw new AvatarMessageError("avatar_unreachable");
      } else {
        // Fails closed: only a provider on the real list makes a demo item a real one.
        demo = isSimulatedContactProvider(avatar.contactsProvider);
        await inbox.create({
          userId: target.userId,
          region: target.region,
          channel: input.channel,
          senderLabel: businessName.slice(0, 120) || "A business",
          businessId,
          subject: input.subject,
          body: input.body,
          simulated: demo,
          source: "business",
          dedupeKey,
        });
      }
    } catch (error) {
      await store.release(reserved.id);
      throw error;
    }
    return {
      id: reserved.id,
      channel: input.channel,
      state: demo ? "recorded" : "sent",
      demo,
      sentAt: reserved.sentAt.toISOString(),
    };
  }
}
