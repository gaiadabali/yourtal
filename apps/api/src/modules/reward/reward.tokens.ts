import type { FactoryProvider } from "@nestjs/common";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";

/** `AppConfig.rewardCashSim.enabled`, as a plain boolean (docs/16 X5). */
export const REWARD_CASH_SIM_ENABLED = Symbol("REWARD_CASH_SIM_ENABLED");

/** On only when asked for, and never in production, whatever the env says. */
export const rewardCashSimProvider: FactoryProvider<boolean> = {
  provide: REWARD_CASH_SIM_ENABLED,
  useFactory: (config: AppConfig): boolean =>
    config.appEnv !== "production" && config.rewardCashSim?.enabled === true,
  inject: [APP_CONFIG],
};
