import {
  Body,
  ConflictException,
  Controller,
  Get,
  GoneException,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import { createOutletSpendSchema } from "@yourtal/contracts/reward/partner-outlet";
import type { OutletSpendView, PartnerOutletList } from "@yourtal/contracts/reward/partner-outlet";
import {
  prizeClaimActionSchema,
  type PrizeVault,
  type VaultPrize,
} from "@yourtal/contracts/reward/prize-vault";
import {
  createTradeOfferSchema,
  type TradeOfferList,
  type TradeOfferView,
} from "@yourtal/contracts/reward/trade";
import type { WalletActivity } from "@yourtal/contracts/reward/wallet-activity";
import {
  createCashRequestSchema,
  type CashRequestView,
  type WalletCashDetail,
} from "@yourtal/contracts/reward/wallet-cash";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { PrincipalService } from "../../shared/authz/principal.service";
import { Idempotent } from "../../shared/idempotency/idempotent.decorator";
import {
  USER_PROFILE_REPOSITORY,
  type UserProfileRepository,
} from "../identity/persistence/user-profile.repository";
import { WalletCashService } from "./cash/wallet-cash.service";
import { OutletSpends } from "./outlets/outlet-spends";
import { REWARD_CASH_SIM_ENABLED } from "./reward.tokens";
import { TradeService } from "./trades/trade.service";
import { PrizeVaultService } from "./vault/prize-vault.service";
import { WalletActivityService } from "./vault/wallet-activity.service";

class CreateCashRequestDto extends createZodDto(createCashRequestSchema) {}
class CreateOutletSpendDto extends createZodDto(createOutletSpendSchema) {}
class CreateTradeOfferDto extends createZodDto(createTradeOfferSchema) {}
class PrizeClaimDto extends createZodDto(prizeClaimActionSchema) {}

const DAY_MS = 24 * 60 * 60_000;
const UUID = new ParseUUIDPipe({ version: "4", errorHttpStatusCode: 404 });

export const WALLET_OUTLET_SPENDS = Symbol("WALLET_OUTLET_SPENDS");

/**
 * docs/16 AA3-AA6: cash top-up and cash-out, the wallet's history, partner
 * outlets, trades and the prize vault. Always the caller's own wallet
 * (`WalletAttributeLoader`). Cash routes answer `cash_sim_disabled` unless the
 * simulation runs; the rest work without cash.
 */
@Controller("api/wallet")
export class WalletCompleteController {
  constructor(
    private readonly principals: PrincipalService,
    private readonly cash: WalletCashService,
    private readonly trades: TradeService,
    private readonly vault: PrizeVaultService,
    private readonly activity: WalletActivityService,
    @Inject(WALLET_OUTLET_SPENDS) private readonly outlets: OutletSpends,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
    @Inject(REWARD_CASH_SIM_ENABLED) private readonly cashSimEnabled: boolean,
  ) {}

  @Authorize({ kind: "wallet", action: "view" })
  @Get("cash")
  async cashDetail(@Req() request: FastifyRequest): Promise<WalletCashDetail> {
    const result = await this.cash.detail(await this.me(request));
    if (typeof result === "string") throw refusal(result);
    return result;
  }

  @Idempotent({ retentionMs: DAY_MS })
  @Authorize({ kind: "wallet", action: "transfer" })
  @Post("cash/requests")
  async cashRequest(
    @Req() request: FastifyRequest,
    @Body() body: CreateCashRequestDto,
  ): Promise<CashRequestView> {
    const result = await this.cash.request(await this.me(request), body);
    if (typeof result === "string") throw refusal(result);
    return result;
  }

  @Authorize({ kind: "wallet", action: "view_history" })
  @Get("activity")
  async history(@Req() request: FastifyRequest): Promise<WalletActivity> {
    return this.activity.list(await this.me(request));
  }

  @Authorize({ kind: "wallet", action: "view" })
  @Get("outlets")
  async outletList(@Req() request: FastifyRequest): Promise<PartnerOutletList> {
    const profile = await this.profile(request);
    return {
      outlets: await this.outlets.listOutlets(profile.region),
      simulated: this.cashSimEnabled,
    };
  }

  @Idempotent({ retentionMs: DAY_MS })
  @Authorize({ kind: "wallet", action: "redeem" })
  @Post("outlets/:outletId/spends")
  async spend(
    @Req() request: FastifyRequest,
    @Param("outletId", UUID) outletId: string,
    @Body() body: CreateOutletSpendDto,
  ): Promise<OutletSpendView> {
    if (!this.cashSimEnabled) throw refusal("cash_sim_disabled");
    const profile = await this.profile(request);
    const result = await this.outlets.create(
      profile.userId,
      profile.region,
      outletId,
      body.amountMinor,
    );
    if (typeof result === "string") throw refusal(result);
    return result;
  }

  @Authorize({ kind: "wallet", action: "view_history" })
  @Get("outlet-spends")
  async spends(@Req() request: FastifyRequest): Promise<{ spends: OutletSpendView[] }> {
    return { spends: await this.outlets.listForMember(await this.me(request)) };
  }

  @Authorize({ kind: "wallet", action: "view" })
  @Get("trades")
  async tradeList(@Req() request: FastifyRequest): Promise<TradeOfferList> {
    return this.trades.list(await this.me(request));
  }

  @Idempotent({ retentionMs: DAY_MS })
  @Authorize({ kind: "wallet", action: "transfer" })
  @Post("trades")
  async offer(
    @Req() request: FastifyRequest,
    @Body() body: CreateTradeOfferDto,
  ): Promise<TradeOfferView> {
    const result = await this.trades.offer(await this.me(request), body);
    if (typeof result === "string") throw refusal(result);
    return result;
  }

  @Idempotent({ retentionMs: DAY_MS })
  @Authorize({ kind: "wallet", action: "transfer" })
  @HttpCode(200)
  @Post("trades/:offerId/:action")
  async resolve(
    @Req() request: FastifyRequest,
    @Param("offerId", UUID) offerId: string,
    @Param("action") action: string,
  ): Promise<TradeOfferView> {
    if (action !== "accept" && action !== "decline" && action !== "cancel") {
      throw new NotFoundException("No such trade action.");
    }
    const result = await this.trades.resolve(await this.me(request), offerId, action);
    if (typeof result === "string") throw refusal(result);
    return result;
  }

  @Authorize({ kind: "wallet", action: "view" })
  @Get("prizes")
  async prizes(@Req() request: FastifyRequest): Promise<PrizeVault> {
    return this.vault.list(await this.me(request));
  }

  @Idempotent({ retentionMs: DAY_MS })
  @Authorize({ kind: "wallet", action: "redeem" })
  @HttpCode(200)
  @Post("prizes/:holdingId/claim")
  async claim(
    @Req() request: FastifyRequest,
    @Param("holdingId", UUID) holdingId: string,
    @Body() body: PrizeClaimDto,
  ): Promise<VaultPrize> {
    const result = await this.vault.claim(await this.me(request), holdingId, body.action);
    if (typeof result === "string") throw refusal(result);
    return result;
  }

  private async me(request: FastifyRequest): Promise<string> {
    return (await this.principals.resolve(request)).id;
  }

  private async profile(request: FastifyRequest) {
    const profile = await this.profiles.findByUserId(await this.me(request));
    if (profile === null) throw new NotFoundException("No such wallet.");
    return profile;
  }
}

const NOT_FOUND = new Set([
  "no_profile",
  "outlet_not_found",
  "offer_not_found",
  "prize_not_found",
  "spend_not_found",
]);

const MESSAGES: Readonly<Record<string, string>> = {
  cash_sim_disabled: "Cash is not available here.",
  top_up_disabled: "Adding cash is not available.",
  terms_not_accepted: "Read and accept the wallet terms first.",
  below_minimum: "That is below the minimum.",
  above_maximum: "That is above the maximum.",
  insufficient_cash: "You do not have that much cash.",
  identity_check_required: "Finish checking your account before you cash out.",
  recipient_not_found: "No member can receive this.",
  trade_to_self: "That is your own avatar.",
  item_not_tradeable: "This item cannot be traded.",
  item_already_offered: "This item is already on offer.",
  price_needs_cash: "A price needs cash, which is not available here.",
  not_open: "This offer is no longer open.",
  step_not_allowed: "That step does not apply now.",
  spend_expired: "This code has expired.",
};

function refusal(code: string): Error {
  if (NOT_FOUND.has(code)) return new NotFoundException({ code, message: "Not found." });
  if (code === "spend_expired") return new GoneException({ code, message: MESSAGES[code] });
  return new ConflictException({ code, message: MESSAGES[code] ?? "Refused." });
}
