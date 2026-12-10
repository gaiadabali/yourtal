import type { AvatarMessageChannel } from "@yourtal/contracts/avatar/avatar-inbox";

// Mirrors the contract's limits. Not imported from there: that file pulls zod into the client
// bundle. `avatar-message.test.tsx` fails if the two drift apart.
export const SUBJECT_MAX = 200;
export const BODY_MAX = 1000;

export const CHANNELS: readonly AvatarMessageChannel[] = ["email", "text", "post"];

export const ERROR_CODES = [
  "message_already_sent_today",
  "avatar_unreachable",
  "business_daily_limit",
  "feature_off",
  "target_not_found",
  "failed",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Sending again would be refused again, so the send button stays off until the dialog is reopened. */
export const TERMINAL_CODES: readonly ErrorCode[] = [
  "message_already_sent_today",
  "business_daily_limit",
  "feature_off",
  "target_not_found",
];
