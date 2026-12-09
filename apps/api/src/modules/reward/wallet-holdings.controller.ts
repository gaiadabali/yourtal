import {
  BadGatewayException,
  Controller,
  Get,
  Inject,
  Logger,
  NotFoundException,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import type { ResultAsync } from "neverthrow";
import type { WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { PrincipalService } from "../../shared/authz/principal.service";
import {
  LEDGER_INTERNAL_CLIENT,
  type LedgerInternalClient,
} from "../../shared/ledger-client/ledger-internal-client";
import {
  VOUCHER_INTERNAL_CLIENT,
  type VoucherInternalClient,
} from "../../shared/voucher-client/voucher-internal-client";
import {
  BUSINESS_ACCOUNT_REPOSITORY,
  type BusinessAccountRepository,
} from "../business/persistence/business-account.repository";
import {
  USER_PROFILE_REPOSITORY,
  type UserProfileRepository,
} from "../identity/persistence/user-profile.repository";
import { toWalletSummary, toWalletVoucher } from "../wallet/wallet-mapping";
import { HOLDINGS_REPOSITORY, type HoldingsRepository } from "./persistence/holdings.repository";
import {
  REWARD_CASH_SETTINGS,
  REWARD_CASH_SIM_ENABLED,
  REWARD_HANDOVERS,
  type RewardCashSettings,
} from "./reward.tokens";
import { toWalletHoldings } from "./wallet-holdings-mapping";

const VOUCHER_PAGE = 20;
const HOLDING_LIMIT = 200;

/**
 * `GET /api/wallet/holdings` (docs/16 X6): everything the caller holds, in
 * one read. Always the caller's own (`WalletAttributeLoader`, `wallet:view`).
 * `GET /api/wallet` keeps its shape; this is the wider read beside it.
 */
@Controller("api/wallet/holdings")
export class WalletHoldingsController {
  private readonly logger = new Logger(WalletHoldingsController.name);

  constructor(
    private readonly principals: PrincipalService,
    @Inject(LEDGER_INTERNAL_CLIENT) private readonly ledger: LedgerInternalClient,
    @Inject(VOUCHER_INTERNAL_CLIENT) private readonly vouchers: VoucherInternalClient,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
    @Inject(BUSINESS_ACCOUNT_REPOSITORY) private readonly businesses: BusinessAccountRepository,
    @Inject(HOLDINGS_REPOSITORY) private readonly holdings: HoldingsRepository,
    @Inject(REWARD_CASH_SIM_ENABLED) private readonly cashSimEnabled: boolean,
    @Inject(REWARD_CASH_SETTINGS) private readonly settings: RewardCashSettings,
    @Inject(REWARD_HANDOVERS) private readonly handoversOn: boolean,
  ) {}

  @Authorize({ kind: "wallet", action: "view" })
  @Get()
  async list(@Req() request: FastifyRequest): Promise<WalletHoldings> {
    const userId = (await this.principals.resolve(request)).id;
    const profile = await this.profiles.findByUserId(userId);
    if (profile === null) throw new NotFoundException("No such wallet.");

    const [balance, page, held, cashEntries, loyaltyAccounts, handovers] = await Promise.all([
      settle(this.ledger.balance(userId)),
      settle(this.vouchers.listForUser({ userId, limit: VOUCHER_PAGE })),
      this.holdings.listHoldings(userId, HOLDING_LIMIT),
      this.cashSimEnabled ? this.holdings.listCashEntries(userId) : Promise.resolve(null),
      this.holdings.listLoyaltyAccounts(userId),
      // WP3: the ways to use each freebie, gift and prize, only while handovers are on.
      this.handoversOn ? this.holdings.listHandovers(userId) : Promise.resolve(undefined),
    ]);
    const summary = toWalletSummary(profile.region, balance);
    const names = await this.namesOf([
      ...page.vouchers.map((row) => row.merchantId),
      ...held.map((row) => row.businessId),
    ]);
    return toWalletHoldings({
      region: profile.region,
      points: { availablePoints: summary.availablePoints, pendingPoints: summary.pendingPoints },
      vouchers: page.vouchers.map((row) => toWalletVoucher(row, names)),
      vouchersHasMore: page.hasMore,
      holdings: held,
      loyaltyAccounts,
      ...(handovers === undefined ? {} : { handovers }),
      cashEntries,
      topUpEnabled: this.settings.topUpEnabled,
      businessNames: names,
      nowMs: Date.now(),
    });
  }

  /** Business display names; one that cannot be read is left out, never guessed. */
  private async namesOf(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    const found = await Promise.all(
      unique.map(async (id) => {
        const account = await this.businesses.findById(id).catch((error: unknown) => {
          this.logger.warn(
            `business ${id} name lookup failed: ${error instanceof Error ? error.message : "unknown"}`,
          );
          return null;
        });
        return [id, account?.displayName] as const;
      }),
    );
    return new Map(
      found.filter((pair): pair is readonly [string, string] => pair[1] !== undefined),
    );
  }
}

// The ledger or voucher service down is not the viewer's fault: a 502, as GET /api/wallet does.
async function settle<T, E extends { readonly code: string }>(
  result: ResultAsync<T, E>,
): Promise<T> {
  const settled = await result;
  if (settled.isErr()) {
    throw new BadGatewayException({
      code: settled.error.code,
      message: "The wallet is unavailable.",
    });
  }
  return settled.value;
}
