import { Inject, Injectable } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { PrincipalService } from "../../shared/authz/principal.service";
import type { ResourceAttributeLoader } from "../../shared/authz/resource-attribute-loader";
import { USER_PROFILE_REPOSITORY } from "../identity/persistence/user-profile.repository";
import type { UserProfileRepository } from "../identity/persistence/user-profile.repository";
import { OffersDb } from "./offers-db";
import { offerParam } from "./offer-params";

/**
 * A named row's own region; for a list or a new row, the caller's account region (the profile,
 * as the auction loader does: the bare principal's jurisdiction is not the account's), so the
 * region wall still applies.
 */
async function regionOf(
  db: OffersDb,
  principals: PrincipalService,
  profiles: UserProfileRepository,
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
  const profile = principal.roles.includes("user")
    ? await profiles.findByUserId(principal.id)
    : null;
  return { id: "list", attr: { region: profile?.region ?? principal.attr.jurisdiction } };
}

@Injectable()
export class CompetitionAttributeLoader implements ResourceAttributeLoader<"competition"> {
  readonly kind = "competition" as const;

  constructor(
    private readonly principals: PrincipalService,
    @Inject(OffersDb) private readonly db: OffersDb,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
  ) {}

  resolve(request: FastifyRequest) {
    return regionOf(
      this.db,
      this.principals,
      this.profiles,
      request,
      "competitionId",
      "competition.competition",
    );
  }
}

@Injectable()
export class TenderAttributeLoader implements ResourceAttributeLoader<"tender"> {
  readonly kind = "tender" as const;

  constructor(
    private readonly principals: PrincipalService,
    @Inject(OffersDb) private readonly db: OffersDb,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
  ) {}

  resolve(request: FastifyRequest) {
    return regionOf(this.db, this.principals, this.profiles, request, "tenderId", "tender.tender");
  }
}
