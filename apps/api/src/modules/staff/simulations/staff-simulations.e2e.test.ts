import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { staffSimulationsSchema } from "@yourtal/contracts/staff/simulations";
import { AppModule } from "../../../app.module";
import { sessionFor } from "../../../shared/testing/session-for";
import { grantStaffRole, ownerPool } from "../staff.test-helper";

/** WP1-T2 over real sessions, Postgres and Cerbos: ops and finance read the register; support and members get 403. */
let app: NestFastifyApplication;
let owner: Pool;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = ownerPool();
});

afterAll(async () => {
  await owner.end();
  await app.close();
});

async function asRole(role: "ops" | "finance" | "support" | null) {
  const session = await sessionFor(app, { jurisdiction: "AU" });
  if (role !== null) await grantStaffRole(owner, session.userId, role);
  return app.inject({
    method: "GET",
    url: "/api/staff/simulations",
    headers: { cookie: session.cookie },
  });
}

describe("GET /api/staff/simulations", () => {
  it("lets ops and finance read every leg", async () => {
    for (const role of ["ops", "finance"] as const) {
      const response = await asRole(role);
      expect(response.statusCode, role).toBe(200);
      const body = staffSimulationsSchema.parse(response.json());
      expect(body.legs.map((leg) => leg.id)).toContain("cash_out_payout");
    }
  });

  it("refuses support and members", async () => {
    expect((await asRole("support")).statusCode).toBe(403);
    expect((await asRole(null)).statusCode).toBe(403);
  });
});
