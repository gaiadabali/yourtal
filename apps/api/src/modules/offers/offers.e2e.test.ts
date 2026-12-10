import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  businessCompetitionEntryListSchema,
  memberCompetitionSchema,
  studioCompetitionListSchema,
  studioCompetitionSchema,
} from "@yourtal/contracts/competition/competition";
import { competitionEntryFormSchema } from "@yourtal/contracts/competition/competition-entry";
import {
  entriesDigestOf,
  seedMatchesCommitment,
  winnerIndexOf,
} from "@yourtal/contracts/competition/draw";
import { librarySearchResultSchema } from "@yourtal/contracts/library/library-search";
import {
  memberTenderSchema,
  openTenderListSchema,
  tenderAwardListSchema,
} from "@yourtal/contracts/tender/tender";
import { walletHoldingsSchema } from "@yourtal/contracts/reward/wallet-holdings";
import { AppModule } from "../../app.module";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import { sessionFor } from "../../shared/testing/session-for";
import { seedBusinessMembership } from "../../shared/testing/seed-business-membership";

/**
 * docs/16 AB over HTTP and Postgres: a competition from Studio create to the business's draw
 * (staging simulation), entered with the avatar, the prize in the winner's wallet and the
 * audit rows; the tender from post to accepted offer and its simulated voucher; the library
 * search's scope. Staging mode is switched on for this file only.
 */
process.env["COMPETITIONS_STAGING_MODE"] = "true";

let app: NestFastifyApplication;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
const HOUR = 60 * 60 * 1000;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

const json = (cookie: string) => ({ cookie, "idempotency-key": `test-${randomUUID()}` });

async function competitionFor(region: "AU" | "ID") {
  const owner = await sessionFor(app, { jurisdiction: region });
  const businessId = await seedBusinessMembership(db, {
    userId: owner.userId,
    role: "owner",
    region,
  });
  const created = await app.inject({
    method: "POST",
    url: `/api/${businessId}/studio/competitions`,
    headers: json(owner.cookie),
    payload: {
      title: "Win a weekend away",
      prizeTitle: "Two nights for two",
      terms: "One entry per member. Adults only. Drawn at random after it closes.",
      opensAt: new Date(Date.now() - HOUR).toISOString(),
      closesAt: new Date(Date.now() + 24 * HOUR).toISOString(),
      jurisdiction: region === "AU" ? "NSW" : "ID",
    },
  });
  expect(created.statusCode).toBe(201);
  const competition = studioCompetitionSchema.parse(created.json());
  return { owner, businessId, competition };
}

describe("competitions", () => {
  it("stores the prize handover methods, reads an old payload as counter, and refuses an empty list", async () => {
    const { owner, businessId, competition } = await competitionFor("AU");
    // competitionFor sends no methods, as an older client would.
    expect(competition.prizeHandoverMethods).toEqual(["counter"]);
    const base = {
      title: "Post it to the winner",
      prizeTitle: "A hamper",
      terms: "One entry per member. Adults only. Drawn at random after it closes.",
      opensAt: new Date(Date.now() - HOUR).toISOString(),
      closesAt: new Date(Date.now() + 24 * HOUR).toISOString(),
      jurisdiction: "NSW",
    };
    const post = (extra: object) =>
      app.inject({
        method: "POST",
        url: `/api/${businessId}/studio/competitions`,
        headers: json(owner.cookie),
        payload: { ...base, ...extra },
      });
    const created = await post({ prizeHandoverMethods: ["post", "email"] });
    expect(created.statusCode).toBe(201);
    const stored = studioCompetitionSchema.parse(created.json());
    expect(stored.prizeHandoverMethods).toEqual(["post", "email"]);
    const list = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/competitions`,
      headers: { cookie: owner.cookie },
    });
    const parsed = studioCompetitionListSchema.parse(list.json());
    expect(
      parsed.competitions.find((c) => c.competitionId === stored.competitionId)
        ?.prizeHandoverMethods,
    ).toEqual(["post", "email"]);
    // Off by default, yet stored.
    expect(parsed.availability.handoversAvailable).toBe(false);
    expect((await post({ prizeHandoverMethods: [] })).statusCode).toBe(400);
  });

  it("runs as a staging simulation, refuses the other region's jurisdiction, and lists it", async () => {
    const { owner, businessId, competition } = await competitionFor("AU");
    expect(competition.mode).toBe("staging_simulation");
    expect(competition.seedCommitment).toMatch(/^[0-9a-f]{64}$/);

    const wrong = await app.inject({
      method: "POST",
      url: `/api/${businessId}/studio/competitions`,
      headers: json(owner.cookie),
      payload: {
        title: "Wrong place",
        prizeTitle: "A prize",
        terms: "One entry per member. Adults only. Drawn at random after it closes.",
        opensAt: new Date().toISOString(),
        closesAt: new Date(Date.now() + HOUR).toISOString(),
        jurisdiction: "ID",
      },
    });
    expect(wrong.statusCode).toBe(409);

    const list = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/competitions`,
      headers: { cookie: owner.cookie },
    });
    const parsed = studioCompetitionListSchema.parse(list.json());
    expect(parsed.availability.mode).toBe("staging_simulation");
    expect(parsed.competitions.map((c) => c.competitionId)).toContain(competition.competitionId);
  });

  it("enters once with the avatar, draws reproducibly, and puts the prize in the winner's wallet", async () => {
    const { owner, businessId, competition } = await competitionFor("AU");
    const id = competition.competitionId;
    const members = await Promise.all([0, 1, 2].map(() => sessionFor(app, { jurisdiction: "AU" })));

    const form = await app.inject({
      method: "GET",
      url: `/api/competitions/${id}/entry-form`,
      headers: { cookie: members[0]!.cookie },
    });
    expect(form.statusCode).toBe(200);
    const parsedForm = competitionEntryFormSchema.parse(form.json());
    expect(parsedForm.canEnter).toBe(true);
    expect(parsedForm.contactVia).toBe("avatar_email");

    for (const member of members) {
      const entered = await app.inject({
        method: "POST",
        url: `/api/competitions/${id}/entries`,
        headers: json(member.cookie),
      });
      expect(entered.statusCode).toBe(201);
      expect(memberCompetitionSchema.parse(entered.json()).entered).toBe(true);
    }
    const again = await app.inject({
      method: "POST",
      url: `/api/competitions/${id}/entries`,
      headers: json(members[0]!.cookie),
    });
    expect(again.statusCode).toBe(409);
    expect(again.json<{ code: string }>().code).toBe("competition_already_entered");

    // The business sees avatars only: no user id anywhere in the body.
    const entries = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/competitions/${id}/entries`,
      headers: { cookie: owner.cookie },
    });
    const parsedEntries = businessCompetitionEntryListSchema.parse(entries.json());
    expect(parsedEntries.entries).toHaveLength(3);
    for (const member of members) expect(entries.body).not.toContain(member.userId);
    for (const member of members) expect(entries.body).not.toContain(member.email);

    const early = await app.inject({
      method: "POST",
      url: `/api/${businessId}/studio/competitions/${id}/draw`,
      headers: json(owner.cookie),
    });
    expect(early.statusCode).toBe(409);
    expect(early.json<{ code: string }>().code).toBe("competition_not_closed");

    await db.execute(
      sql`UPDATE competition.competition SET closes_at = now() - interval '1 second' WHERE id = ${id}`,
    );
    const drawn = await app.inject({
      method: "POST",
      url: `/api/${businessId}/studio/competitions/${id}/draw`,
      headers: json(owner.cookie),
    });
    expect(drawn.statusCode).toBe(200);
    const result = studioCompetitionSchema.parse(drawn.json());
    expect(result.state).toBe("drawn");
    const draw = result.draw!;
    expect(seedMatchesCommitment(draw.seed, competition.seedCommitment)).toBe(true);
    const ordered = parsedEntries.entries.map((e) => e.entryId);
    expect(draw.entriesDigest).toBe(entriesDigestOf(ordered));
    expect(draw.winnerIndex).toBe(winnerIndexOf(draw.seed, id, draw.entriesDigest, 3));
    expect(result.winner?.entryId).toBe(ordered[draw.winnerIndex!]);

    const again2 = await app.inject({
      method: "POST",
      url: `/api/${businessId}/studio/competitions/${id}/draw`,
      headers: json(owner.cookie),
    });
    expect(again2.statusCode).toBe(409);

    // Exactly one member won; their wallet holds the prize and they were told.
    const views = await Promise.all(
      members.map(async (member) => {
        const res = await app.inject({
          method: "GET",
          url: `/api/competitions/${id}`,
          headers: { cookie: member.cookie },
        });
        return { member, view: memberCompetitionSchema.parse(res.json()) };
      }),
    );
    const winners = views.filter((v) => v.view.won === true);
    expect(winners).toHaveLength(1);
    const winner = winners[0]!.member;
    const holdings = await app.inject({
      method: "GET",
      url: "/api/wallet/holdings",
      headers: { cookie: winner.cookie },
    });
    const wallet = walletHoldingsSchema.parse(holdings.json());
    expect(wallet.prizes.map((p) => p.title)).toContain("Two nights for two");
    expect(wallet.entries.find((e) => e.title === "Win a weekend away")?.state).toBe("used");

    const notices = await db.execute<{ n: string }>(
      sql`SELECT count(*)::text AS n FROM me.notification WHERE user_id = ${winner.userId} AND category = 'competition_won'`,
    );
    expect(notices.rows[0]?.n).toBe("1");
    const audit = await db.execute<{ action: string }>(
      sql`SELECT action FROM competition.audit WHERE competition_id = ${id} ORDER BY id`,
    );
    expect(audit.rows.map((r) => r.action)).toEqual([
      "created",
      "entered",
      "entered",
      "entered",
      "drawn",
      "prize_issued",
      "winner_notified",
    ]);
  });

  it("the other region cannot see or enter it", async () => {
    const { competition } = await competitionFor("AU");
    const idMember = await sessionFor(app, { jurisdiction: "ID" });
    const res = await app.inject({
      method: "POST",
      url: `/api/competitions/${competition.competitionId}/entries`,
      headers: json(idMember.cookie),
    });
    expect(res.statusCode).toBe(403);
  });
});

async function counterBusiness(region: "AU" | "ID", counter = true) {
  const owner = await sessionFor(app, { jurisdiction: region });
  const businessId = await seedBusinessMembership(db, {
    userId: owner.userId,
    role: "owner",
    region,
  });
  if (counter) {
    await db.execute(
      sql`UPDATE business.business_accounts SET roles = '["advertiser","redeemer"]'::jsonb WHERE id = ${businessId}`,
    );
  }
  return { owner, businessId };
}

describe("the tender", () => {
  it("post, two offers, accept one: a simulated voucher at the bid price, the other told", async () => {
    const member = await sessionFor(app, { jurisdiction: "AU" });
    const posted = await app.inject({
      method: "POST",
      url: "/api/tenders",
      headers: json(member.cookie),
      payload: {
        title: "Running shoes",
        category: "sport_outdoors",
        budgetMinMinor: 8000,
        budgetMaxMinor: 15000,
      },
    });
    expect(posted.statusCode, posted.body).toBe(201);
    const tender = memberTenderSchema.parse(posted.json());
    const openDays = (Date.parse(tender.closesAt) - Date.parse(tender.createdAt)) / (24 * HOUR);
    expect(openDays).toBeCloseTo(3, 3);

    const [a, b] = await Promise.all([counterBusiness("AU"), counterBusiness("AU")]);
    const plain = await counterBusiness("AU", false);
    const refused = await app.inject({
      method: "GET",
      url: `/api/${plain.businessId}/studio/tenders`,
      headers: { cookie: plain.owner.cookie },
    });
    expect(refused.statusCode).toBe(403);

    const seen = await app.inject({
      method: "GET",
      url: `/api/${a.businessId}/studio/tenders`,
      headers: { cookie: a.owner.cookie },
    });
    const open = openTenderListSchema.parse(seen.json());
    expect(open.tenders.map((t) => t.tenderId)).toContain(tender.tenderId);
    expect(seen.body).not.toContain(member.userId);

    for (const [biz, price] of [
      [a, 12000],
      [b, 11000],
    ] as const) {
      const bid = await app.inject({
        method: "POST",
        url: `/api/${biz.businessId}/studio/tenders/${tender.tenderId}/bids`,
        headers: json(biz.owner.cookie),
        payload: { priceMinor: price, note: "Two colours in stock" },
      });
      expect(bid.statusCode).toBe(201);
    }
    const twice = await app.inject({
      method: "POST",
      url: `/api/${a.businessId}/studio/tenders/${tender.tenderId}/bids`,
      headers: json(a.owner.cookie),
      payload: { priceMinor: 9000 },
    });
    expect(twice.statusCode).toBe(409);

    const mine = await app.inject({
      method: "GET",
      url: `/api/tenders/${tender.tenderId}`,
      headers: { cookie: member.cookie },
    });
    const withOffers = memberTenderSchema.parse(mine.json());
    expect(withOffers.offers.map((o) => o.priceMinor)).toEqual([11000, 12000]);

    const accepted = await app.inject({
      method: "POST",
      url: `/api/tenders/${tender.tenderId}/accept`,
      headers: json(member.cookie),
      payload: { bidId: withOffers.offers[0]!.bidId },
    });
    expect(accepted.statusCode).toBe(200);
    const done = memberTenderSchema.parse(accepted.json());
    expect(done.state).toBe("accepted");
    expect(done.award).toMatchObject({ faceValueMinor: 11000, currency: "AUD", simulated: true });
    expect(done.offers.map((o) => o.state).sort()).toEqual(["lost", "won"]);

    const awards = await app.inject({
      method: "GET",
      url: "/api/tenders/awards",
      headers: { cookie: member.cookie },
    });
    expect(tenderAwardListSchema.parse(awards.json()).awards).toHaveLength(1);

    const lostNotice = await db.execute<{ n: string }>(
      sql`SELECT count(*)::text AS n FROM me.notification WHERE user_id = ${a.owner.userId} AND category = 'tender_offer_lost'`,
    );
    expect(lostNotice.rows[0]?.n).toBe("1");
    const commission = await db.execute<{ c: string }>(
      sql`SELECT commission_minor::text AS c FROM tender.award WHERE tender_id = ${tender.tenderId}`,
    );
    expect(commission.rows[0]?.c).toBe("0");
  });

  it("caps open tenders per member", async () => {
    const member = await sessionFor(app, { jurisdiction: "ID" });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await app.inject({
        method: "POST",
        url: "/api/tenders",
        headers: json(member.cookie),
        payload: {
          title: `Rice cooker ${String(i)}`,
          category: "home_garden",
          budgetMinMinor: 300000,
          budgetMaxMinor: 500000,
        },
      });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });
});

describe("the discount library", () => {
  it("needs a region when signed out, and answers a search in the catalogue's shape", async () => {
    const none = await app.inject({ method: "GET", url: "/api/store/library/search?q=coffee" });
    expect(none.statusCode).toBe(400);
    const res = await app.inject({
      method: "GET",
      url: "/api/store/library/search?q=coffe&region=AU",
    });
    expect(res.statusCode).toBe(200);
    const parsed = librarySearchResultSchema.parse(res.json());
    for (let i = 1; i < parsed.matches.length; i += 1) {
      expect(Math.round(parsed.matches[i - 1]!.relevance * 10)).toBeGreaterThanOrEqual(
        Math.round(parsed.matches[i]!.relevance * 10),
      );
    }
  });
});
