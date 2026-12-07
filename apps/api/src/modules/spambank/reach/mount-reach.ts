import { Logger } from "@nestjs/common";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import {
  SPAMBANK_REACH_PREFIX,
  senderAppealRequestSchema,
  senderPayRequestSchema,
} from "@yourtal/contracts/spambank/reach";
import type { SenderPage, SenderPayResult } from "@yourtal/contracts/spambank/reach";
import { canonicalOptoutDomain } from "../autoreply/optout";
import { fileAppeal, senderBlockState } from "./blocks.store";
import { payInvoice, senderInvoices } from "./invoices.store";
import { verifyReachSig } from "./rules";
import type { ReachPaymentProvider } from "./simulated-payments";

/**
 * The sender's side of pay-to-reach, on the raw Fastify instance like the opt-out (the signed path is the
 * whole credential; no YourTal session exists for a business that mailed a member):
 *
 * - `GET  /api/spambank/reach/:domain/:sig`          open invoices for the domain, and whether it is shut out;
 * - `POST /api/spambank/reach/:domain/:sig/pay`      `{ref, idempotencyKey}`: SIMULATED payment;
 * - `POST /api/spambank/reach/:domain/:sig/appeal`   `{contactEmail, reason}`: ask staff to lift a block.
 *
 * Nothing returned names a member or carries mail content. Rate limits are per client address and per
 * domain, in memory (one API process on staging).
 */

export interface ReachContext {
  readonly pool: Pool;
  readonly optoutKey: string | undefined;
  /** Null when pay-to-reach is off: every route answers 404. */
  readonly provider: ReachPaymentProvider | null;
  readonly now?: () => Date;
}

const logger = new Logger("SpambankReach");
const BODY_LIMIT = 8 * 1024;

type Params = { domain?: string; sig?: string };

class Window {
  private readonly hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly ms: number,
  ) {}
  allow(key: string, now: number): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.ms);
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 50_000) this.hits.clear();
    return true;
  }
}

function send(reply: FastifyReply, status: number, body: unknown): FastifyReply {
  return reply.code(status).header("cache-control", "no-store").send(body);
}

export async function mountSpambankReach(
  fastify: FastifyInstance,
  ctx: ReachContext,
): Promise<void> {
  const reads = new Window(120, 60_000);
  const writes = new Window(20, 60_000);
  const appeals = new Window(3, 24 * 3_600_000);

  function verified(request: FastifyRequest): string | null {
    if (ctx.optoutKey === undefined) return null;
    const params = request.params as Params;
    const domain = canonicalOptoutDomain(params.domain ?? "");
    if (domain === null) return null;
    return verifyReachSig(ctx.optoutKey, domain, params.sig ?? "") ? domain : null;
  }

  await fastify.register((scope, _options, done) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser(
      "application/json",
      { parseAs: "string", bodyLimit: BODY_LIMIT },
      (_request, body, parsed) => {
        try {
          parsed(null, body === "" ? {} : (JSON.parse(String(body)) as unknown));
        } catch {
          parsed(null, null);
        }
      },
    );
    scope.setErrorHandler((error, _request, reply) => {
      logger.error(`reach request failed: ${error instanceof Error ? error.message : "error"}`);
      if (reply.sent || reply.raw.headersSent) return;
      void send(reply, 503, { code: "spambank_unavailable", message: "Try again in a minute." });
    });

    const base = `${SPAMBANK_REACH_PREFIX}/:domain/:sig`;
    const now = (): Date => (ctx.now ?? (() => new Date()))();
    const guard = (request: FastifyRequest, reply: FastifyReply, window: Window): string | null => {
      if (ctx.provider === null) {
        void send(reply, 404, { code: "not_found", message: "Not available." });
        return null;
      }
      if (!window.allow(request.ip, now().getTime())) {
        void send(reply, 429, { code: "rate_limited", message: "Too many requests." });
        return null;
      }
      const domain = verified(request);
      if (domain === null) {
        void send(reply, 404, { code: "invalid_link", message: "This link is not valid." });
        return null;
      }
      return domain;
    };

    scope.get(base, async (request, reply) => {
      const domain = guard(request, reply, reads);
      if (domain === null) return reply;
      const [invoices, state] = await Promise.all([
        senderInvoices(ctx.pool, domain),
        senderBlockState(ctx.pool, domain),
      ]);
      const page: SenderPage = {
        senderDomain: domain,
        simulated: true,
        blocked: state.blocked,
        appealOpen: state.appealOpen,
        invoices: state.blocked ? [] : invoices,
      };
      return send(reply, 200, page);
    });

    scope.post(`${base}/pay`, async (request, reply) => {
      const domain = guard(request, reply, writes);
      if (domain === null || ctx.provider === null) return reply;
      if (!writes.allow(`domain:${domain}`, now().getTime())) {
        return send(reply, 429, { code: "rate_limited", message: "Too many requests." });
      }
      const body = senderPayRequestSchema.safeParse(request.body);
      if (!body.success)
        return send(reply, 400, { code: "invalid_request", message: "ref and idempotencyKey." });
      const outcome = await payInvoice(ctx.pool, {
        orgDomain: domain,
        ref: body.data.ref,
        idempotencyKey: body.data.idempotencyKey,
        provider: ctx.provider,
        now: now(),
      });
      const result: SenderPayResult = { outcome, ref: body.data.ref, simulated: true };
      logger.log(`reach payment ${body.data.ref} for ${domain}: ${outcome} (simulated)`);
      return send(reply, outcome === "not_found" ? 404 : 200, result);
    });

    scope.post(`${base}/appeal`, async (request, reply) => {
      const domain = guard(request, reply, writes);
      if (domain === null) return reply;
      if (!appeals.allow(`domain:${domain}`, now().getTime())) {
        return send(reply, 429, {
          code: "rate_limited",
          message: "Appeals are limited to three a day.",
        });
      }
      const body = senderAppealRequestSchema.safeParse(request.body);
      if (!body.success) {
        return send(reply, 400, {
          code: "invalid_request",
          message: "A contact email and a reason of 20+ characters.",
        });
      }
      const result = await fileAppeal(ctx.pool, domain, body.data, now());
      return send(reply, result === "filed" ? 202 : 409, {
        outcome: result,
      });
    });
    done();
  });
  logger.log(`pay-to-reach sender routes mounted at ${SPAMBANK_REACH_PREFIX}`);
}
