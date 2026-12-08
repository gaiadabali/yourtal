import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterEach, describe, expect, it } from "vitest";
import type { Principal } from "@yourtal/authz/principal";
import { avatarSchema } from "@yourtal/contracts/avatar/avatar";
import { AsyncPrincipalResolver } from "../../shared/authz/async-principal-resolver";
import { AvatarController } from "./avatar.controller";
import { AvatarService } from "./avatar.service";
import { createSimulatedAvatarContacts } from "./contacts/simulated-avatar-contacts";
import { MemoryAvatarStore } from "./testing/memory-avatar-store";

/**
 * The avatar routes as HTTP, without a database or Cerbos: a fake principal and the in-memory
 * store. Cerbos's `me` rules are covered by the policy suite.
 */
function principalOf(ageBand: "adult" | null, id = "user-ana"): Principal {
  return {
    id,
    roles: ["user"],
    attr: {
      jurisdiction: "AU",
      businessRoles: {},
      isSuspended: false,
      ...(ageBand === null ? {} : { ageBand }),
    },
  };
}

let app: NestFastifyApplication;

async function start(principal: Principal): Promise<MemoryAvatarStore> {
  const store = new MemoryAvatarStore();
  const moduleRef = await Test.createTestingModule({
    controllers: [AvatarController],
    providers: [
      {
        provide: AvatarService,
        useValue: new AvatarService({ store, provider: createSimulatedAvatarContacts() }),
      },
      { provide: AsyncPrincipalResolver, useValue: { resolve: () => Promise.resolve(principal) } },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return store;
}

afterEach(async () => {
  await app.close();
});

describe("GET /api/avatar/me", () => {
  it("makes the adult's avatar on first read and returns it in the contract's shape", async () => {
    const store = await start(principalOf("adult"));
    store.emails.set("user-ana", "braveotter@yourtal.gaiada.com");
    const response = await app.inject({ method: "GET", url: "/api/avatar/me" });
    expect(response.statusCode).toBe(200);
    const avatar = avatarSchema.parse(response.json());
    expect(avatar.email).toMatchObject({ state: "issued" });
    expect(avatar.phone).toMatchObject({ state: "issued", simulated: true });
    expect(store.rows.size).toBe(1);
  });

  it("gives a principal with no adult age band a name and no contacts", async () => {
    await start(principalOf(null));
    const avatar = avatarSchema.parse(
      (await app.inject({ method: "GET", url: "/api/avatar/me" })).json(),
    );
    expect(avatar.email.state).toBe("not_allowed");
    expect(avatar.phone.state).toBe("not_allowed");
    expect(avatar.poBox.state).toBe("not_allowed");
  });
});

describe("POST /api/avatar/me/name", () => {
  it("takes no name from the caller: a body is ignored and a generated name comes back", async () => {
    await start(principalOf("adult"));
    const response = await app.inject({
      method: "POST",
      url: "/api/avatar/me/name",
      payload: { name: "Jane Citizen" },
    });
    expect(response.statusCode).toBe(200);
    expect(avatarSchema.parse(response.json()).name).not.toBe("Jane Citizen");
  });

  it("allows three changes, then answers 429 with when it resets", async () => {
    await start(principalOf("adult"));
    for (let i = 0; i < 3; i += 1) {
      expect((await app.inject({ method: "POST", url: "/api/avatar/me/name" })).statusCode).toBe(
        200,
      );
    }
    const refused = await app.inject({ method: "POST", url: "/api/avatar/me/name" });
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ code: "avatar_regeneration_limit" });
    expect(typeof refused.json<{ resetsAt: string }>().resetsAt).toBe("string");
  });
});
