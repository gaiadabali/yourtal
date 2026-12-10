import type { FactoryProvider } from "@nestjs/common";
import { APP_CONFIG } from "../../../config/app-config.module";
import type { AppConfig } from "../../../config/app-config";

/** `AppConfig.avatarInbox.inbox` (AVATAR_INBOX, off by default), as a plain boolean. */
export const AVATAR_INBOX_ENABLED = Symbol("AVATAR_INBOX_ENABLED");

export const avatarInboxEnabledProvider: FactoryProvider<boolean> = {
  provide: AVATAR_INBOX_ENABLED,
  useFactory: (config: AppConfig): boolean => config.avatarInbox?.inbox === true,
  inject: [APP_CONFIG],
};
