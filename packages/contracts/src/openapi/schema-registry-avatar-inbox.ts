import {
  avatarInboxForwardResultSchema,
  avatarMessageSentSchema,
  avatarInboxItemSchema,
  avatarInboxPageSchema,
  sendAvatarMessageSchema,
  staffAvatarInboxSimulatedSchema,
  staffAvatarInboxSimulateSchema,
} from "../avatar/avatar-inbox";
import type { ContractComponent } from "./schema-registry";

/** WP4-T2, T4 and T6: the avatar's inbox of texts and post, the staff demo tool, and Studio's message. */
export const AVATAR_INBOX_CONTRACT_COMPONENTS: readonly ContractComponent[] = [
  {
    id: "AvatarInboxItem",
    schema: avatarInboxItemSchema,
    description:
      "One text or piece of post in the avatar's inbox. `simulated` is true for a demo item: nothing was dialled or posted.",
    crossFieldRules: [],
  },
  {
    id: "AvatarInboxPage",
    schema: avatarInboxPageSchema,
    description:
      "A page of the avatar inbox, newest first, discarded items left out. `available` is false while the inbox is switched off. `nextCursor` is opaque.",
    crossFieldRules: [],
  },
  {
    id: "AvatarInboxForwardResult",
    schema: avatarInboxForwardResultSchema,
    description:
      "The answer to asking for an item to be forwarded. A demo item cannot be: `forwarded` is false, `reason` says why, and the item is unchanged.",
    crossFieldRules: [],
  },
  {
    id: "StaffAvatarInboxSimulate",
    schema: staffAvatarInboxSimulateSchema,
    description:
      "Support or ops writing a demo text or piece of post into a member's avatar inbox.",
    crossFieldRules: [],
  },
  {
    id: "StaffAvatarInboxSimulated",
    schema: staffAvatarInboxSimulatedSchema,
    description:
      "The item the staff tool wrote: its id and time, always demo. The member's contacts are never returned.",
    crossFieldRules: [],
  },
  {
    id: "SendAvatarMessage",
    schema: sendAvatarMessageSchema,
    description:
      "A business's message to an avatar (OD-11, transactional only). `target` is exactly one of `entryId` (an entry in one of its competitions), `claimId` (the holding id of a claim on its handovers) or `prizeHoldingId` (a prize from one of its competitions). The member is found on the server; the business never names or learns who they are.",
    crossFieldRules: [],
  },
  {
    id: "AvatarMessageSent",
    schema: avatarMessageSentSchema,
    description:
      "The answer to a business: that the message was recorded and delivered, never where. No address, number or box appears. `demo` is true when a text or post went to a demo number or box (an inbox item; nothing was dialled or posted).",
    crossFieldRules: [],
  },
];
