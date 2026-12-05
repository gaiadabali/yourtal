import { Controller, Get, HttpCode, HttpException, HttpStatus, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import type { Avatar } from "@yourtal/contracts/avatar/avatar";
import type { Principal } from "@yourtal/authz/principal";
import { AsyncPrincipalResolver } from "../../shared/authz/async-principal-resolver";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../shared/rate-limit/rate-limit.decorator";
import { AvatarService } from "./avatar.service";
import type { AvatarPerson } from "./avatar.service";

export function personOf(principal: Principal): AvatarPerson {
  return {
    userId: principal.id,
    region: principal.attr.jurisdiction,
    adult: principal.attr.ageBand === "adult",
    onHold: principal.attr.isSuspended,
  };
}

/**
 * The signed-in member's own avatar. There is no route that takes a name: a member can only ask
 * for another generated one. Both routes are about the caller's own account, so they share the
 * `me` resource's settings actions.
 */
@Controller("api/avatar/me")
export class AvatarController {
  constructor(
    // `AsyncPrincipalResolver`: `ageBand` is only filled by the profile-reading resolver.
    private readonly principals: AsyncPrincipalResolver,
    private readonly avatars: AvatarService,
  ) {}

  @Authorize({ kind: "me", action: "view_settings" })
  @NotValueMoving("Reads the caller's avatar; the first read makes it, and a repeat finds it.")
  @Get()
  async view(@Req() request: FastifyRequest): Promise<Avatar> {
    return this.avatars.view(personOf(await this.principals.resolve(request)));
  }

  @RateLimit({ routeId: "avatar.me.name", identity: { max: 10, windowSeconds: 60 } })
  @NotValueMoving("A new generated name, never money; three a day, counted in the database.")
  @Authorize({ kind: "me", action: "update_settings" })
  @Post("name")
  @HttpCode(HttpStatus.OK)
  async regenerate(@Req() request: FastifyRequest): Promise<Avatar> {
    const outcome = await this.avatars.regenerate(personOf(await this.principals.resolve(request)));
    if (outcome.ok) return outcome.avatar;
    throw new HttpException(
      {
        code: outcome.code,
        message: "Your avatar's name can change three times a day.",
        resetsAt: outcome.resetsAt,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
