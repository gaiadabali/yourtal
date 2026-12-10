import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  WALLET_TERMS_FEATURES,
  acceptWalletTermsSchema,
  type PublicWalletTerms,
  type WalletTermsAcceptance,
  type WalletTermsFeature,
} from "@yourtal/contracts/reward/wallet-terms";
import { Authorize, PublicRoute } from "../../../shared/authz/authorize.decorator";
import { PrincipalService } from "../../../shared/authz/principal.service";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { WalletTermsService } from "./wallet-terms.service";

class AcceptWalletTermsDto extends createZodDto(acceptWalletTermsSchema) {}

const MESSAGES = {
  terms_not_published: "There are no terms to accept yet.",
  terms_version_mismatch: "These terms have changed. Open them again.",
} as const;

const isFeature = (value: string): value is WalletTermsFeature =>
  WALLET_TERMS_FEATURES.some((feature) => feature === value);

/** WP1-T9 (OD-5): the wallet terms. Public status, then the member's own acceptance. */
@Controller("api")
export class WalletTermsController {
  constructor(
    private readonly principals: PrincipalService,
    private readonly terms: WalletTermsService,
  ) {}

  @PublicRoute(
    "Whether the wallet terms are live is public: the terms page and the app both read it.",
  )
  @NotValueMoving("A read.")
  @Get("public/wallet-terms")
  publicStatus(): PublicWalletTerms {
    return this.terms.publicStatus();
  }

  @Authorize({ kind: "wallet", action: "view" })
  @Get("wallet/terms")
  async status(@Req() request: FastifyRequest): Promise<WalletTermsAcceptance> {
    return this.terms.status((await this.principals.resolve(request)).id);
  }

  @Authorize({ kind: "wallet", action: "accept_terms" })
  @NotValueMoving("Accepting moves nothing, and a repeat is a no-op on the primary key.")
  @HttpCode(200)
  @Post("wallet/terms/:feature/accept")
  async accept(
    @Req() request: FastifyRequest,
    @Param("feature") feature: string,
    @Body() body: AcceptWalletTermsDto,
  ): Promise<WalletTermsAcceptance> {
    if (!isFeature(feature)) {
      throw new NotFoundException({ code: "terms_feature_not_found", message: "Not found." });
    }
    const userId = (await this.principals.resolve(request)).id;
    const result = await this.terms.accept(userId, feature, body.version);
    if (result === "no_profile")
      throw new NotFoundException({ code: result, message: "Not found." });
    if (typeof result === "string") {
      throw new ConflictException({ code: result, message: MESSAGES[result] });
    }
    return result;
  }
}
