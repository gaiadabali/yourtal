import type { FactoryProvider } from "@nestjs/common";
import { APP_CONFIG } from "../../../config/app-config.module";
import type { AppConfig } from "../../../config/app-config";

/**
 * `AppConfig.avatarInbox.messages` (AVATAR_MESSAGES, off by default) as a plain boolean. A message
 * is delivered into the avatar's inbox or its mailbox, so the controller also needs AVATAR_INBOX
 * on: with either off the route answers 409 `feature_off`.
 */
export const AVATAR_MESSAGES_ENABLED = Symbol("AVATAR_MESSAGES_ENABLED");

export const avatarMessagesEnabledProvider: FactoryProvider<boolean> = {
  provide: AVATAR_MESSAGES_ENABLED,
  useFactory: (config: AppConfig): boolean =>
    config.avatarInbox?.messages === true,
  inject: [APP_CONFIG],
};
