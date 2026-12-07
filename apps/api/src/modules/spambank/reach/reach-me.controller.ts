import { Body, Controller, Delete, Get, Param, Put, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import { setReachPriceRequestSchema } from "@yourtal/contracts/spambank/reach";
import type {
  MemberReachOverview,
  MemberSenders,
  VoteResult,
} from "@yourtal/contracts/spambank/reach";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { SpambankReachService } from "./reach.service";

class SetPriceDto extends createZodDto(setReachPriceRequestSchema) {}

/**
 * Pay-to-reach for the signed-in member (theme 8): their price, the invoices their mail raised, what was
 * paid to them (simulated), and the senders they can vote to shut out. Cerbos `spambank` `open`: adults in
 * good standing, the same people who may open the mailbox.
 */
@Controller("api/spambank/me/reach")
export class SpambankReachMeController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly reach: SpambankReachService,
  ) {}

  @Authorize({ kind: "spambank", action: "open" })
  @Get()
  async overview(@Req() request: FastifyRequest): Promise<MemberReachOverview> {
    return this.reach.overview((await this.principals.resolve(request)).id);
  }

  @RateLimit({ routeId: "spambank.reach.price", identity: { max: 30, windowSeconds: 60 } })
  @NotValueMoving("Sets the member's own price to the value sent; a repeat sets the same value.")
  @Authorize({ kind: "spambank", action: "open" })
  @Put("price")
  async setPrice(
    @Body() body: SetPriceDto,
    @Req() request: FastifyRequest,
  ): Promise<MemberReachOverview> {
    return this.reach.setPrice((await this.principals.resolve(request)).id, body.amountMinor);
  }

  @Authorize({ kind: "spambank", action: "open" })
  @Get("senders")
  async senders(@Req() request: FastifyRequest): Promise<MemberSenders> {
    return this.reach.senders((await this.principals.resolve(request)).id);
  }

  @RateLimit({ routeId: "spambank.reach.vote", identity: { max: 30, windowSeconds: 60 } })
  @NotValueMoving("One vote per member per sender (primary key); a repeat changes nothing.")
  @Authorize({ kind: "spambank", action: "open" })
  @Put("senders/:domain/vote")
  async vote(@Param("domain") domain: string, @Req() request: FastifyRequest): Promise<VoteResult> {
    return this.reach.vote((await this.principals.resolve(request)).id, domain, true);
  }

  @RateLimit({ routeId: "spambank.reach.unvote", identity: { max: 30, windowSeconds: 60 } })
  @NotValueMoving("Removes the member's own vote; a repeat finds none to remove.")
  @Authorize({ kind: "spambank", action: "open" })
  @Delete("senders/:domain/vote")
  async unvote(
    @Param("domain") domain: string,
    @Req() request: FastifyRequest,
  ): Promise<VoteResult> {
    return this.reach.vote((await this.principals.resolve(request)).id, domain, false);
  }
}
