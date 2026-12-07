import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  HttpException,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  acceptOfferSchema,
  placeTenderBidSchema,
  postTenderSchema,
  tenderCategorySchema,
  type MemberTender,
  type MemberTenderList,
  type OpenTender,
  type OpenTenderList,
  type TenderAwardList,
  type TenderErrorCode,
} from "@yourtal/contracts/tender/tender";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { offerParam } from "../offer-params";
import { TenderError, TenderService, type TenderMember } from "./tender.service";

class PostTenderDto extends createZodDto(postTenderSchema) {}
class AcceptOfferDto extends createZodDto(acceptOfferSchema) {}
class PlaceBidDto extends createZodDto(placeTenderBidSchema) {}

const MESSAGES: Record<TenderErrorCode, [number, string]> = {
  tender_not_found: [404, "No such tender."],
  tender_closed: [409, "This tender has closed."],
  tender_limit_reached: [429, "That's the limit for now. Try again later."],
  tender_bid_exists: [409, "Your business already made an offer on this tender."],
  tender_bid_not_found: [404, "No such offer on this tender."],
  tender_bid_expired: [409, "This offer is no longer valid."],
  tender_not_a_counter_business: [403, "Only businesses with a counter can make offers."],
  tender_own_offer_only: [403, "Only your own offers."],
};

function toHttp(code: TenderErrorCode): HttpException {
  const [status, message] = MESSAGES[code];
  if (status === 404) return new NotFoundException({ code, message });
  if (status === 403) return new ForbiddenException({ code, message });
  if (status === 429) return new HttpException({ code, message }, HttpStatus.TOO_MANY_REQUESTS);
  return new ConflictException({ code, message });
}

async function http<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof TenderError) throw toHttp(error.code);
    throw error;
  }
}

const tenderIdOf = (request: FastifyRequest): string => offerParam(request, "tenderId");

/** A member's tenders: post a purchase, see offers (business name and offer only), accept one. */
@Controller("api/tenders")
export class MemberTenderController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly tenders: TenderService,
  ) {}

  private async member(request: FastifyRequest): Promise<TenderMember> {
    const principal = await this.principals.resolve(request);
    return { userId: principal.id, region: principal.attr.jurisdiction };
  }

  @Authorize({ kind: "tender", action: "view" })
  @NotValueMoving("A read.")
  @Get()
  async list(@Req() request: FastifyRequest): Promise<MemberTenderList> {
    return { tenders: await this.tenders.listForMember(await this.member(request)) };
  }

  @Authorize({ kind: "tender", action: "view" })
  @NotValueMoving("A read: the simulated vouchers won through tenders.")
  @Get("awards")
  async awards(@Req() request: FastifyRequest): Promise<TenderAwardList> {
    return { awards: await this.tenders.awards(await this.member(request)) };
  }

  @RateLimit({ routeId: "tenders.post", identity: { max: 10, windowSeconds: 3600 } })
  @NotValueMoving("Posts a purchase; nothing is paid. Limits are counted in the database.")
  @Authorize({ kind: "tender", action: "post" })
  @Post()
  async post(@Req() request: FastifyRequest, @Body() body: PostTenderDto): Promise<MemberTender> {
    const member = await this.member(request);
    return http(() => this.tenders.post(member, body));
  }

  @Authorize({ kind: "tender", action: "view" })
  @NotValueMoving("A read.")
  @Get(":tenderId")
  async view(
    @Req() request: FastifyRequest,
    @Param("tenderId") tenderId: string,
  ): Promise<MemberTender> {
    const member = await this.member(request);
    return http(() => this.tenders.viewForMember(member, tenderId));
  }

  @NotValueMoving(
    "Accepts once: the row lock and state make a repeat a 409; the voucher is simulated.",
  )
  @Authorize({ kind: "tender", action: "accept", idFrom: tenderIdOf })
  @Post(":tenderId/accept")
  @HttpCode(HttpStatus.OK)
  async accept(
    @Req() request: FastifyRequest,
    @Param("tenderId") tenderId: string,
    @Body() body: AcceptOfferDto,
  ): Promise<MemberTender> {
    const member = await this.member(request);
    return http(() => this.tenders.accept(member, tenderId, body.bidId));
  }
}

/** Businesses with a counter: see open tenders in their region and make one offer each. */
@Controller("api/:tenantId/studio/tenders")
export class StudioTenderController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly tenders: TenderService,
  ) {}

  @Authorize({ kind: "listing", action: "view" })
  @NotValueMoving("A read: purchases only, never who posted them.")
  @Get()
  async list(
    @Param("tenantId") tenantId: string,
    @Query("category") category?: string,
  ): Promise<OpenTenderList> {
    const parsed = category === undefined ? undefined : tenderCategorySchema.safeParse(category);
    return http(async () => ({
      tenders: await this.tenders.openForBusiness(
        tenantId,
        parsed?.success ? parsed.data : undefined,
      ),
    }));
  }

  @RateLimit({ routeId: "studio.tenders.bid", identity: { max: 60, windowSeconds: 3600 } })
  @NotValueMoving(
    "One offer per business per tender (a UNIQUE); nothing is paid until accepted, and then only simulated.",
  )
  @Authorize({ kind: "listing", action: "create" })
  @Post(":tenderId/bids")
  async bid(
    @Req() request: FastifyRequest,
    @Param("tenantId") tenantId: string,
    @Param("tenderId") tenderId: string,
    @Body() body: PlaceBidDto,
  ): Promise<OpenTender> {
    const actor = await this.principals.resolve(request);
    return http(() => this.tenders.bid(tenantId, actor.id, tenderId, body));
  }
}
