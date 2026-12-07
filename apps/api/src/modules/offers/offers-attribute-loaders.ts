import { Inject, Injectable } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { PrincipalService } from "../../shared/authz/principal.service";
import type { ResourceAttributeLoader } from "../../shared/authz/resource-attribute-loader";
import { OffersDb } from "./offers-db";
import { offerParam } from "./offer-params";

/** A named row's own region; for a list, the caller's own, so the region wall still applies. */
async function regionOf(
  db: OffersDb,
  principals: PrincipalService,
  request: FastifyRequest,
  param: string,
  table: string,
): Promise<{ readonly id: string; readonly attr: Readonly<Record<string, unknown>> } | null> {
  const params: unknown = request.params;
  const named = typeof params === "object" && params !== null && param in params;
  if (named) {
    const id = offerParam(request, param);
    if (id === "") return null;
    const { rows } = await db.pool.query<{ region: string }>(
      `SELECT region FROM ${table} WHERE id = $1`,
      [id],
    );
    return rows[0] === undefined ? null : { id, attr: { region: rows[0].region } };
  }
  const principal = await principals.resolve(request);
  return { id: "list", attr: { region: principal.attr.jurisdiction } };
}

@Injectable()
export class CompetitionAttributeLoader implements ResourceAttributeLoader<"competition"> {
  readonly kind = "competition" as const;

  constructor(
    private readonly principals: PrincipalService,
    @Inject(OffersDb) private readonly db: OffersDb,
  ) {}

  resolve(request: FastifyRequest) {
    return regionOf(this.db, this.principals, request, "competitionId", "competition.competition");
  }
}

@Injectable()
export class TenderAttributeLoader implements ResourceAttributeLoader<"tender"> {
  readonly kind = "tender" as const;

  constructor(
    private readonly principals: PrincipalService,
    @Inject(OffersDb) private readonly db: OffersDb,
  ) {}

  resolve(request: FastifyRequest) {
    return regionOf(this.db, this.principals, request, "tenderId", "tender.tender");
  }
}
