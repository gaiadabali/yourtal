import { BadRequestException, Controller, Get, Inject, Query, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import {
  librarySearchQuerySchema,
  type LibrarySearchResult,
} from "@yourtal/contracts/library/library-search";
import { regionSchema } from "@yourtal/contracts/region";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { PublicRoute } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { resolveCatalogueScope } from "../../store/catalogue-scope";
import { OffersDb } from "../offers-db";
import { searchLibrary } from "./library-search";

/** docs/16 AB: "tell it what you're about to buy". Same public surface and scope as the catalogue. */
@Controller("api/store/library")
export class LibraryController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    @Inject(OffersDb) private readonly db: OffersDb,
  ) {}

  @PublicRoute(
    "The discount library searches the public store catalogue (active listings only), with the " +
      "catalogue's own region and audience scope.",
  )
  @RateLimit({ routeId: "store.library.search", ip: { max: 120, windowSeconds: 60 } })
  @NotValueMoving("A read.")
  @Get("search")
  async search(
    @Query() query: Record<string, string | string[] | undefined>,
    @Req() request: FastifyRequest,
  ): Promise<LibrarySearchResult> {
    const parsed = librarySearchQuerySchema.safeParse(query);
    const regionParam =
      typeof query["region"] === "string" ? regionSchema.safeParse(query["region"]) : null;
    if (!parsed.success || (regionParam !== null && !regionParam.success)) {
      throw new BadRequestException({ code: "invalid_query", message: "unsupported search value" });
    }
    const principal = await this.principals.resolve(request);
    const scope = resolveCatalogueScope(
      principal,
      regionParam?.success ? regionParam.data : undefined,
    );
    if (scope.kind === "anonymous_region_required") {
      throw new BadRequestException({
        code: "region_required",
        message: "an anonymous request must state a region query param",
      });
    }
    if (scope.kind === "region_mismatch") {
      return { region: principal.attr.jurisdiction, query: parsed.data.q, matches: [] };
    }
    const matches = await searchLibrary(this.db.pool, {
      q: parsed.data.q,
      region: scope.region,
      audiences: scope.audiences,
      district: parsed.data.district,
      limit: parsed.data.limit,
    });
    return { region: scope.region, query: parsed.data.q, matches };
  }
}
