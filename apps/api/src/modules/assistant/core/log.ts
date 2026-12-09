import { createHash } from "node:crypto";
import { limiterKey } from "./ratelimit";
import type { AnswerRoute } from "./types";

/**
 * The assistant's log (docs/32 §2.4): one JSON line per answer on stdout, which pm2 keeps (30 days, then
 * deleted). No transcript in v1: the line has no question or answer text, no raw IP and no user agent, by
 * type, not by care: `AnswerFields` has nowhere to put them.
 *
 * The IP (an IPv6 address by its /64) and the session id are SHA-256 hashes salted with
 * `YT_ASSISTANT_LOG_SALT` plus the UTC date, so lines from one visitor group within a day and cannot be
 * joined across days or with anything else.
 */

export interface AnswerFields {
  readonly id: string;
  readonly ip: string;
  readonly sessionId: string;
  readonly route: AnswerRoute;
  readonly intent: string;
  readonly flags: readonly string[];
  /** A page from the brand's allow-list, or "" when the request named none of them. */
  readonly page: string;
  readonly firstMs: number | null;
  readonly totalMs: number;
  readonly model?: string;
  readonly tokensIn?: number;
  readonly tokensOut?: number;
  /** OpenRouter's `usage.cost`, in USD. */
  readonly cost?: number;
  readonly code?: string;
}

export interface Log {
  answer(fields: AnswerFields): void;
  /** Codes and messages only, never visitor text or a header. */
  error(msg: string, fields?: Readonly<Record<string, string | number | undefined>>): void;
  info(ev: string, fields?: Readonly<Record<string, string | number | boolean | undefined>>): void;
  hash(value: string): string;
}

export interface LogOptions {
  readonly brand: string;
  readonly salt: string;
  readonly now?: () => number;
  readonly write?: (line: string) => void;
}

export function createLog(options: LogOptions): Log {
  const now = options.now ?? Date.now;
  const write =
    options.write ??
    ((line: string): void => {
      process.stdout.write(`${line}\n`);
    });
  const hash = (value: string): string => {
    const day = new Date(now()).toISOString().slice(0, 10);
    return createHash("sha256")
      .update(`${options.salt}|${day}|${value}`)
      .digest("hex")
      .slice(0, 16);
  };
  const line = (obj: Record<string, unknown>): void => {
    try {
      write(JSON.stringify(obj));
    } catch {
      // Logging never breaks a request.
    }
  };
  const ts = (): string => new Date(now()).toISOString();
  const base = (ev: string): Record<string, unknown> => ({
    t: ts(),
    svc: "assistant",
    brand: options.brand,
    ev,
  });

  return {
    hash,
    answer(f) {
      line({
        ...base("answer"),
        id: f.id,
        route: f.route,
        intent: f.intent,
        flags: f.flags,
        page: f.page,
        model: f.model ?? null,
        tokensIn: f.tokensIn ?? null,
        tokensOut: f.tokensOut ?? null,
        cost: f.cost ?? null,
        firstMs: f.firstMs,
        totalMs: f.totalMs,
        ipH: hash(`ip:${limiterKey(f.ip)}`),
        sidH: hash(`sid:${f.sessionId}`),
        ...(f.code === undefined ? {} : { code: f.code }),
      });
    },
    error(msg, fields = {}) {
      line({ ...base("error"), msg, ...fields });
    },
    info(ev, fields = {}) {
      line({ ...base(ev), ...fields });
    },
  };
}
