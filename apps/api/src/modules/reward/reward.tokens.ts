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

/** `AppConfig.rewardHandovers.enabled` (WP3), as a plain boolean. */
export const REWARD_HANDOVERS = Symbol("REWARD_HANDOVERS");

export const rewardHandoversProvider: FactoryProvider<boolean> = {
  provide: REWARD_HANDOVERS,
  useFactory: (config: AppConfig): boolean => config.rewardHandovers?.enabled === true,
  inject: [APP_CONFIG],
};

/** `AppConfig.partnerOutlets.enabled` (WP2), as a plain boolean. */
export const PARTNER_OUTLETS = Symbol("PARTNER_OUTLETS");

export const partnerOutletsProvider: FactoryProvider<boolean> = {
  provide: PARTNER_OUTLETS,
  useFactory: (config: AppConfig): boolean => config.partnerOutlets?.enabled === true,
  inject: [APP_CONFIG],
};

/** `AppConfig.tradeSwap.enabled` (WP2-T6), as a plain boolean. */
export const TRADE_SWAP = Symbol("TRADE_SWAP");

export const tradeSwapProvider: FactoryProvider<boolean> = {
  provide: TRADE_SWAP,
  useFactory: (config: AppConfig): boolean => config.tradeSwap?.enabled === true,
  inject: [APP_CONFIG],
};

/** WP1 switches on top of the cash simulation (top-up OD-3, cash-out rail OD-4). */
export interface RewardCashSettings {
  readonly topUpEnabled: boolean;
  /** Absent means `book`: only an explicit `payout` sends money through the payout driver. */
  readonly cashOutRail?: "book" | "payout";
}

export const REWARD_CASH_SETTINGS = Symbol("REWARD_CASH_SETTINGS");

export const rewardCashSettingsProvider: FactoryProvider<RewardCashSettings> = {
  provide: REWARD_CASH_SETTINGS,
  useFactory: (config: AppConfig): RewardCashSettings => ({
    topUpEnabled: config.rewardCash?.topUpEnabled === true,
    // Belt and braces: boot already refuses `payout` in production.
    cashOutRail:
      config.appEnv !== "production" && config.rewardCash?.cashOutRail === "payout"
        ? "payout"
        : "book",
  }),
  inject: [APP_CONFIG],
};
