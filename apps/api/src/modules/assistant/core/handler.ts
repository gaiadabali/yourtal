import { randomBytes } from "node:crypto";
import { validateChatRequest } from "./guard-input";
import type { Harness, LlmPlan } from "./harness";
import type { Llm, LlmUsage } from "./llm";
import type { AnswerFields, Log } from "./log";
import type { Limiter } from "./ratelimit";
import { openSse, sendJson } from "./sse";
import type { RawResponse } from "./sse";
import type { AnswerRoute, BrandProfile, ChatRequest } from "./types";

/**
 * The two routes as plain functions over the raw response (docs/32 §2.1, A6). `mount.ts` has already applied
 * the proxy gate, the browser checks and the body limit; this owns validation, the limits, the stream and the
 * log line. Event order: `meta`, `delta`*, an optional `replace`, `actions`, `done`; or `meta`, `error`.
 */

export const PING_MS = 15_000;

/** Marks a body the JSON parser could not read, so the route answers 400 rather than throwing. */
export const UNREADABLE_BODY = Symbol("unreadable-body");

export interface HandlerDeps {
  readonly profile: BrandProfile;
  readonly harness: Harness;
  /** Null when the assistant is off: status says so and chat is a 404. */
  readonly llm: Llm | null;
  readonly limiter: Limiter;
  readonly log: Log;
  readonly now?: () => number;
  readonly pingMs?: number;
  /** Delay between the pieces of a fixed line. */
  readonly chunkDelayMs?: number;
}

/** What one answer's log line is built from, filled in as the answer goes. */
interface Rec {
  readonly id: string;
  route: AnswerRoute;
  intent: string;
  flags: string[];
  firstMs: number | null;
  model: string | null;
  usage: LlmUsage | null;
  code: string | null;
}

function lineOf(
  rec: Rec,
  req: { ip: string; sessionId: string; page: string },
  totalMs: number,
): AnswerFields {
  const u = rec.usage;
  return {
    id: rec.id,
    ip: req.ip,
    sessionId: req.sessionId,
    page: req.page,
    route: rec.route,
    intent: rec.intent,
    flags: rec.flags,
    firstMs: rec.firstMs,
    totalMs,
    ...(rec.model === null ? {} : { model: rec.model }),
    ...(typeof u?.prompt_tokens === "number" ? { tokensIn: u.prompt_tokens } : {}),
    ...(typeof u?.completion_tokens === "number" ? { tokensOut: u.completion_tokens } : {}),
    ...(typeof u?.cost === "number" ? { cost: u.cost } : {}),
    ...(rec.code === null ? {} : { code: rec.code }),
  };
}

export interface AssistantHandler {
  status(res: RawResponse): void;
  chat(req: { readonly body: unknown; readonly ip: string }, res: RawResponse): Promise<void>;
}

/** Split text into ~3-word pieces, keeping every character. */
export function chunkWords(text: string, perChunk = 3): string[] {
  const words = text.match(/\s*\S+\s*/g) ?? [];
  const out: string[] = [];
  for (let i = 0; i < words.length; i += perChunk) out.push(words.slice(i, i + perChunk).join(""));
  const used = out.join("");
  if (used.length < text.length) out.push(text.slice(used.length));
  return out;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || ms <= 0) {
      resolve();
      return;
    }
    const done = (): void => {
      signal.removeEventListener("abort", done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

export function createHandler(deps: HandlerDeps): AssistantHandler {
  const { profile, harness, llm, limiter, log } = deps;
  const now = deps.now ?? Date.now;
  const pingMs = deps.pingMs ?? PING_MS;
  const chunkDelayMs = deps.chunkDelayMs ?? 16;

  async function stream(value: ChatRequest, ip: string, res: RawResponse): Promise<void> {
    const started = now();
    const id = randomBytes(5).toString("hex");
    const who = { ip, sessionId: value.sessionId, page: value.page.path };
    const record: Rec = {
      id,
      route: "error",
      intent: "unknown",
      flags: [],
      firstMs: null,
      model: null,
      usage: null,
      code: null,
    };
    const hit = limiter.hitChat(ip, value.sessionId);
    const sse = openSse(res);
    if (!hit.ok) {
      sse.send("meta", { id, intent: hit.code });
      sse.send("error", { code: hit.code, text: profile.errorText(hit.code) });
      sse.close();
      record.route = "limited";
      record.intent = hit.code;
      record.code = hit.code;
      log.answer(lineOf(record, who, now() - started));
      return;
    }

    const upstream = new AbortController();
    const life = { finished: false, clientGone: false };
    const onClose = (): void => {
      if (!life.finished && res.writableFinished !== true) {
        life.clientGone = true;
        upstream.abort();
      }
    };
    res.on("close", onClose);
    const ping = setInterval(() => sse.comment("ping"), pingMs);
    ping.unref();
    const fail = (): void => {
      record.route = "error";
      record.code = "unavailable";
      sse.send("error", { code: "unavailable", text: profile.errorText("unavailable") });
    };

    try {
      const plan = harness.plan(value);
      record.intent = plan.intent;
      record.flags = [...plan.flags];
      sse.send("meta", { id, intent: plan.intent });
      if (plan.kind === "canned") {
        record.route = plan.route;
        for (const piece of chunkWords(plan.text)) {
          if (life.clientGone) return;
          sse.send("delta", { t: piece });
          record.firstMs ??= now() - started;
          await sleep(chunkDelayMs, upstream.signal);
        }
        if (life.clientGone) return;
        sse.send("actions", plan.actions);
        sse.send("done", { sources: [], ms: now() - started });
        return;
      }
      if (llm === null) {
        fail();
        return;
      }
      // Only a model answer spends the day's global budget; fixed lines are free.
      const daily = limiter.spendDaily();
      if (!daily.ok) {
        record.route = "limited";
        record.code = daily.code;
        sse.send("error", { code: daily.code, text: profile.errorText(daily.code) });
        return;
      }
      await modelAnswer(plan, llm, sse, upstream, life, record, started);
    } catch (e) {
      log.error("answer failed", { id, err: e instanceof Error ? e.name : "error" });
      fail();
    } finally {
      life.finished = true;
      clearInterval(ping);
      if (!upstream.signal.aborted) upstream.abort();
      sse.close();
      res.off("close", onClose);
      if (life.clientGone && record.code === null) {
        record.route = "error";
        record.code = "aborted";
      }
      log.answer(lineOf(record, who, now() - started));
    }
  }

  async function modelAnswer(
    plan: LlmPlan,
    model: Llm,
    sse: ReturnType<typeof openSse>,
    upstream: AbortController,
    life: { clientGone: boolean },
    record: Rec,
    started: number,
  ): Promise<void> {
    const filter = harness.filter(plan);
    let failure: unknown = null;
    let pushed = false;
    try {
      for await (const ev of model.stream({
        messages: plan.messages,
        params: plan.params,
        signal: upstream.signal,
      })) {
        if (life.clientGone) break;
        if (ev.type === "usage") {
          record.usage = ev.usage;
          record.model = ev.model;
          continue;
        }
        pushed = true;
        record.firstMs ??= now() - started;
        const r = filter.push(ev.text);
        if (r.text !== "") sse.send("delta", { t: r.text });
        if (r.stop === true) {
          upstream.abort(); // stop paying for tokens nobody will see
          break;
        }
      }
    } catch (e) {
      failure = e;
    }
    if (life.clientGone) return;
    if (failure !== null && !pushed) {
      const info = failure as { code?: unknown; status?: unknown };
      log.error("upstream failed", {
        id: record.id,
        code: typeof info.code === "string" ? info.code : "error",
        status: typeof info.status === "number" ? info.status : undefined,
      });
      record.route = "error";
      record.code = "unavailable";
      sse.send("error", { code: "unavailable", text: profile.errorText("unavailable") });
      return;
    }
    const end = filter.end();
    record.flags = [...record.flags, ...end.flags];
    if (end.tail !== "") sse.send("delta", { t: end.tail });
    if (end.replace !== undefined) sse.send("replace", { text: end.replace });
    record.route = end.replace === undefined ? "model" : "filtered";
    if (failure !== null) {
      // Cut off after the first token: what passed the guard stays, then a polite error.
      record.route = "error";
      record.code = "unavailable";
      sse.send("error", { code: "unavailable", text: profile.errorText("unavailable") });
      return;
    }
    sse.send("actions", end.actions);
    sse.send("done", { sources: end.sources, ms: now() - started });
  }

  return {
    status(res) {
      sendJson(res, 200, { ok: llm !== null });
    },
    async chat(req, res) {
      if (llm === null) {
        sendJson(res, 404, { error: "not_found" });
        return;
      }
      const v =
        req.body === UNREADABLE_BODY
          ? ({ ok: false } as const)
          : validateChatRequest(req.body, profile.pages);
      if (!v.ok) {
        sendJson(res, 400, { error: "bad_request" });
        return;
      }
      if (!limiter.acquire()) {
        sendJson(res, 503, { error: "busy" }, { "Retry-After": "10" });
        return;
      }
      try {
        await stream(v.value, req.ip, res);
      } catch (e) {
        log.error("chat failed", { err: e instanceof Error ? e.name : "error" });
        if (!res.headersSent) sendJson(res, 500, { error: "server_error" });
        else if (!res.writableEnded) res.end();
      } finally {
        limiter.release();
      }
    },
  };
}
