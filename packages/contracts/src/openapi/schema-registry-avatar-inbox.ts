import {
  avatarInboxForwardResultSchema,
  avatarInboxItemSchema,
  avatarInboxPageSchema,
  staffAvatarInboxSimulatedSchema,
  staffAvatarInboxSimulateSchema,
} from "../avatar/avatar-inbox";
import type { ContractComponent } from "./schema-registry";

/** WP4-T2 and T4: the avatar's inbox of texts and post, and the staff tool that writes a demo item. */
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
];
