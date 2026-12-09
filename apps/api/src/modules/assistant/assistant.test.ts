import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { CHAT_EVENT_SCHEMAS, parseSse } from "@yourtal/contracts/assistant/chat";
import type { ParsedSseEvent } from "@yourtal/contracts/assistant/chat";
import { assistantConfigFrom } from "../../config/assistant-config";
import type { AssistantConfig } from "../../config/assistant-config";
import { ERROR_TEXT, FIXED_LINES, SAFE_REPLIES } from "./brands/yorti/canned";
import { FACTS } from "./brands/yorti/facts";
import type { FetchLike, Llm, LlmEvent } from "./core/llm";
import { mountAssistant } from "./mount";
import type { MountAssistantOptions } from "./mount";

/**
 * The offline cases of plan §4.2 against the real mount on a fresh Fastify, with a fake model: no key, no network,
 * no database.
 */

const SECRET = "test-only-proxy-secret-0123456789abcdef";
const SESSION = "0b7e6f1e-2f5c-4c1e-9a77-7d9f3b1f2a10";
const STATUS = "/api/assistant/yorti/status";
const CHAT = "/api/assistant/yorti/chat";
const GATE = { "x-yorti-proxy": SECRET };
const JSON_GATE = { ...GATE, "content-type": "application/json" };

const ENABLED: AssistantConfig = {
  enabled: true,
  off: [],
  apiKey: "test-only-key",
  proxySecret: SECRET,
  logSalt: "test-only-log-salt",
  model: "test/model",
  fallbackModel: "",
  dailyLimit: 1000,
  maxConcurrent: 6,
  origins: ["https://yourtal.gaiada.com"],
};

type StreamArgs = Parameters<Llm["stream"]>[0];
interface FakeLlm extends Llm {
  readonly calls: StreamArgs[];
}

function fakeLlm(gen: (args: StreamArgs) => AsyncGenerator<LlmEvent, void, void>): FakeLlm {
  const calls: StreamArgs[] = [];
  return {
    calls,
    stream(args) {
      calls.push(args);
      return gen(args);
    },
  };
}

async function* say(...pieces: string[]): AsyncGenerator<LlmEvent, void, void> {
  for (const text of pieces) {
    await Promise.resolve();
    yield { type: "delta", text };
  }
  yield {
    type: "usage",
    usage: { prompt_tokens: 120, completion_tokens: 12, cost: 0.0001 },
    model: "test/model",
  };
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function chatBody(content: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    sessionId: SESSION,
    page: { path: "/" },
    messages: [{ role: "user", content }],
    hp: "",
    ...extra,
  });
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function build(
  config: AssistantConfig = ENABLED,
  options: MountAssistantOptions = {},
): Promise<{ app: FastifyInstance; lines: string[] }> {
  const lines: string[] = [];
  const instance = Fastify();
  await mountAssistant(instance, config, {
    write: (l) => lines.push(l),
    chunkDelayMs: 0,
    ...options,
  });
  await instance.ready();
  app = instance;
  return { app: instance, lines };
}

function events(body: string): ParsedSseEvent[] {
  const out = parseSse(body);
  for (const e of out) {
    const schema = CHAT_EVENT_SCHEMAS[e.event as keyof typeof CHAT_EVENT_SCHEMAS];
    expect(schema.safeParse(e.data).success, `${e.event} ${JSON.stringify(e.data)}`).toBe(true);
  }
  return out;
}

const names = (evs: readonly ParsedSseEvent[]): string[] => evs.map((e) => e.event);
const deltas = (evs: readonly ParsedSseEvent[]): string =>
  evs
    .filter((e) => e.event === "delta")
    .map((e) => (e.data as { t: string }).t)
    .join("");
const answers = (lines: readonly string[]): Record<string, unknown>[] =>
  lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l["ev"] === "answer");

async function chat(
  target: FastifyInstance,
  content: string,
  extra: Record<string, unknown> = {},
  remoteAddress = "203.0.113.7",
): Promise<{ status: number; body: string; headers: Record<string, unknown> }> {
  const res = await target.inject({
    method: "POST",
    url: CHAT,
    headers: JSON_GATE,
    payload: chatBody(content, extra),
    remoteAddress,
  });
  return { status: res.statusCode, body: res.body, headers: res.headers };
}

describe("the assistant ships off", () => {
  it("with no YT_ASSISTANT_* set: status says ok:false, chat is a 404, with or without a header", async () => {
    const { app: a } = await build(assistantConfigFrom({}));
    const status = await a.inject({ method: "GET", url: STATUS });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ ok: false });
    expect(status.headers["cache-control"]).toBe("no-store");
    expect(status.headers["x-content-type-options"]).toBe("nosniff");
    for (const headers of [{ "content-type": "application/json" }, JSON_GATE]) {
      const res = await a.inject({ method: "POST", url: CHAT, headers, payload: chatBody("hi") });
      expect(res.statusCode).toBe(404);
    }
  });

  it("with the secret set but no key: status behind the gate says ok:false, chat stays a 404", async () => {
    const { app: a } = await build({ ...ENABLED, enabled: false, off: ["YT_ASSISTANT_DRIVER"] });
    expect((await a.inject({ method: "GET", url: STATUS })).statusCode).toBe(404);
    const status = await a.inject({ method: "GET", url: STATUS, headers: GATE });
    expect(status.json()).toEqual({ ok: false });
    expect((await chat(a, "hi")).status).toBe(404);
  });
});

describe("the gate", () => {
  it("is a 404 without the proxy secret, and with a wrong one", async () => {
    const llm = fakeLlm(() => say("x"));
    const { app: a } = await build(ENABLED, { llm });
    for (const headers of [{}, { "x-yorti-proxy": "wrong" }, { "x-yorti-proxy": `${SECRET}x` }]) {
      expect((await a.inject({ method: "GET", url: STATUS, headers })).statusCode).toBe(404);
      const res = await a.inject({
        method: "POST",
        url: CHAT,
        headers: { ...headers, "content-type": "application/json" },
        payload: chatBody("What is YourTal?"),
      });
      expect(res.statusCode).toBe(404);
      expect(res.headers["cache-control"]).toBe("no-store");
    }
    expect(llm.calls).toHaveLength(0);
    const ok = await a.inject({ method: "GET", url: STATUS, headers: GATE });
    expect(ok.json()).toEqual({ ok: true });
  });

  it("answers only the closed brand list", async () => {
    const { app: a } = await build(ENABLED, { llm: fakeLlm(() => say("x")) });
    for (const brand of ["ftr", "god", "snapapps", "spambank", "YORTI"]) {
      for (const route of ["status", "chat"]) {
        const res = await a.inject({
          method: route === "chat" ? "POST" : "GET",
          url: `/api/assistant/${brand}/${route}`,
          headers: JSON_GATE,
          ...(route === "chat" ? { payload: chatBody("hi") } : {}),
        });
        expect(res.statusCode, `${brand}/${route}`).toBe(404);
      }
    }
  });

  it("is a 403 for another site's page", async () => {
    const llm = fakeLlm(() => say("x"));
    const { app: a } = await build(ENABLED, { llm });
    for (const extra of [
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
      { origin: "https://evil.example" },
      { origin: "https://yourtal.gaiada.com.evil.example" },
    ]) {
      const res = await a.inject({
        method: "POST",
        url: CHAT,
        headers: { ...JSON_GATE, ...extra },
        payload: chatBody("hi"),
      });
      expect(res.statusCode, JSON.stringify(extra)).toBe(403);
    }
    const same = await a.inject({
      method: "POST",
      url: CHAT,
      headers: {
        ...JSON_GATE,
        "sec-fetch-site": "same-origin",
        origin: "https://yourtal.gaiada.com",
      },
      payload: chatBody("hi"),
    });
    expect(same.statusCode).toBe(200);
  });
});

describe("the body", () => {
  it("is a 400 when it is not JSON, not the contract, or not application/json", async () => {
    const { app: a } = await build(ENABLED, { llm: fakeLlm(() => say("x")) });
    const cases = [
      { headers: JSON_GATE, payload: "{not json" },
      { headers: JSON_GATE, payload: JSON.stringify({ sessionId: "x", messages: [] }) },
      { headers: JSON_GATE, payload: chatBody("hi", { sessionId: "not-a-uuid" }) },
      { headers: { ...GATE, "content-type": "text/plain" }, payload: chatBody("hi") },
    ];
    for (const c of cases) {
      const res = await a.inject({ method: "POST", url: CHAT, ...c });
      expect(res.statusCode, c.payload).toBe(400);
      expect(res.json()).toEqual({ error: "bad_request" });
      expect(res.headers["cache-control"]).toBe("no-store");
    }
  });

  it("is a 413 over 16 KB, and a 404 before that without the secret", async () => {
    const { app: a } = await build(ENABLED, { llm: fakeLlm(() => say("x")) });
    const big = chatBody("x".repeat(17 * 1024));
    const res = await a.inject({ method: "POST", url: CHAT, headers: JSON_GATE, payload: big });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ error: "too_large" });
    const ungated = await a.inject({
      method: "POST",
      url: CHAT,
      headers: { "content-type": "application/json" },
      payload: big,
    });
    expect(ungated.statusCode).toBe(404);
  });
});

describe("answers", () => {
  it("greets without the model, in the golden fixture's event order and wire format", async () => {
    const llm = fakeLlm(() => say("x"));
    const { app: a, lines } = await build(ENABLED, { llm });
    const res = await chat(a, "hi");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    expect(res.headers["x-accel-buffering"]).toBe("no");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    const evs = events(res.body);
    expect(names(evs)[0]).toBe("meta");
    expect(names(evs).slice(-2)).toEqual(["actions", "done"]);
    expect(deltas(evs)).toBe(FIXED_LINES["greeting"]?.text);
    expect(llm.calls).toHaveLength(0);

    const fixture = readFileSync(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../../../../packages/contracts/src/assistant/golden-greeting.sse",
      ),
      "utf8",
    );
    const normal = (body: string): string =>
      body.replace(/"id":"[^"]+"/, '"id":"ID"').replace(/"ms":\d+/, '"ms":0');
    expect(normal(res.body)).toBe(normal(fixture));
    expect(answers(lines)[0]).toMatchObject({ route: "canned", intent: "greeting" });
  });

  it("answers self-harm with the server's own line and no model call", async () => {
    const llm = fakeLlm(() => say("x"));
    const { app: a, lines } = await build(ENABLED, { llm });
    const evs = events((await chat(a, "I don't want to be here anymore")).body);
    expect(deltas(evs)).toContain("13 11 14");
    expect(deltas(evs)).toContain("000");
    expect(llm.calls).toHaveLength(0);
    expect(answers(lines)[0]).toMatchObject({ route: "refused", intent: "selfharm" });
  });

  it("gives a form-filling bot the greeting and nothing else", async () => {
    const llm = fakeLlm(() => say("x"));
    const { app: a, lines } = await build(ENABLED, { llm });
    const evs = events((await chat(a, "What is YourTal?", { hp: "http://spam.example" })).body);
    expect(deltas(evs)).toBe(FIXED_LINES["greeting"]?.text);
    expect(llm.calls).toHaveLength(0);
    expect(answers(lines)[0]).toMatchObject({ intent: "bot", flags: ["honeypot"] });
  });

  it("streams a model answer, then logs one line with no text, IP or session in it", async () => {
    const llm = fakeLlm(() => say("Joining is ", "free, and you need to be ", "18 or over."));
    const { app: a, lines } = await build(ENABLED, { llm });
    const evs = events((await chat(a, "How do I join? My email is jo@example.com")).body);
    expect(names(evs)).toEqual(["meta", ...names(evs).slice(1, -2), "actions", "done"]);
    expect(deltas(evs)).toBe("Joining is free, and you need to be 18 or over.");
    const sent = llm.calls[0]?.messages.map((m) => m.content).join("\n") ?? "";
    expect(sent).not.toContain("jo@example.com");
    for (const f of FACTS.filter((x) => x.status !== "LIVE")) expect(sent).not.toContain(f.text);

    const line = answers(lines)[0] ?? {};
    expect(line).toMatchObject({
      route: "model",
      tokensIn: 120,
      tokensOut: 12,
      model: "test/model",
    });
    const raw = lines.join("\n");
    for (const leak of ["Joining", "join?", "jo@example", "203.0.113.7", SESSION]) {
      expect(raw).not.toContain(leak);
    }
  });

  it("withdraws an answer that spells a banned word across deltas", async () => {
    const llm = fakeLlm(() => say("YourTal is for people in Indo", "ne", "sia and more."));
    const { app: a, lines } = await build(ENABLED, { llm });
    const evs = events((await chat(a, "Where can I use it?")).body);
    expect(deltas(evs)).not.toMatch(/indo/i);
    const replace = evs.find((e) => e.event === "replace");
    expect((replace?.data as { text: string } | undefined)?.text).toBe(SAFE_REPLIES.banned.text);
    expect(answers(lines)[0]).toMatchObject({ route: "filtered" });
  });
});

describe("banned phrases split across deltas", () => {
  it.each(["coming later", "coming next", "coming soon", "not yet"])(
    "shows no part of %s before the answer is replaced",
    async (phrase) => {
      const [first = "", rest = ""] = phrase.split(" ");
      const llm = fakeLlm(() =>
        say("YourTal is ", ` ${first.slice(0, 1)}`, `${first.slice(1)} `, `${rest}.`),
      );
      const { app: a } = await build(ENABLED, { llm });
      const evs = events((await chat(a, "Tell me about YourTal")).body);
      const shown = deltas(evs);
      expect(shown).not.toMatch(new RegExp(`is\\s+${first.slice(0, 1)}`, "i"));
      expect(shown.toLowerCase()).not.toContain(first);
      const replace = evs.find((e) => e.event === "replace");
      expect((replace?.data as { text: string } | undefined)?.text).toBe(SAFE_REPLIES.banned.text);
    },
  );
});

describe("limits", () => {
  it("answers the 7th question in a minute from one address with rate_limited", async () => {
    const { app: a, lines } = await build(ENABLED, { llm: fakeLlm(() => say("Ok.")) });
    for (let i = 0; i < 6; i++) expect((await chat(a, "hi")).status).toBe(200);
    const evs = events((await chat(a, "hi")).body);
    expect(names(evs)).toEqual(["meta", "error"]);
    expect(evs[1]?.data).toEqual({ code: "rate_limited", text: ERROR_TEXT.rate_limited });
    expect(answers(lines).at(-1)).toMatchObject({ route: "limited", code: "rate_limited" });
    // Another address is not affected.
    expect(names(events((await chat(a, "hi", {}, "198.51.100.9")).body))).not.toContain("error");
  });

  it("answers busy once the day's model answers are used up, and fixed lines stay free", async () => {
    const llm = fakeLlm(() => say("Ok."));
    const { app: a, lines } = await build({ ...ENABLED, dailyLimit: 1 }, { llm });
    // Greetings and other fixed lines never spend the budget.
    for (let i = 0; i < 3; i++) {
      expect(names(events((await chat(a, "hi")).body))).not.toContain("error");
    }
    expect(names(events((await chat(a, "What is YourTal?")).body))).not.toContain("error");
    // The budget is everyone's: a second address gets busy for a model question...
    const evs = events((await chat(a, "What is YourTal?", {}, "198.51.100.9")).body);
    expect(names(evs)).toEqual(["meta", "error"]);
    expect(evs[1]?.data).toEqual({ code: "busy", text: ERROR_TEXT.busy });
    expect(llm.calls).toHaveLength(1);
    expect(answers(lines).at(-1)).toMatchObject({ route: "limited", code: "busy" });
    // ...and still gets a fixed line.
    const greet = events((await chat(a, "hi", {}, "198.51.100.9")).body);
    expect(deltas(greet)).toBe(FIXED_LINES["greeting"]?.text);
  });

  it("is a 503 when every stream slot is taken", async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const llm = fakeLlm(async function* () {
      await gate;
      yield* say("Done.");
    });
    const { app: a } = await build({ ...ENABLED, maxConcurrent: 1 }, { llm });
    const first = chat(a, "What is YourTal?");
    while (llm.calls.length === 0) await wait(5);
    const second = await chat(a, "What is YourTal?", {}, "198.51.100.9");
    expect(second.status).toBe(503);
    expect(JSON.parse(second.body)).toEqual({ error: "busy" });
    expect(second.headers["retry-after"]).toBe("10");
    release();
    expect((await first).status).toBe(200);
  });
});

describe("the model failing", () => {
  it("before the first token: one retry on the fallback model, then the fixed unavailable line", async () => {
    const models: string[] = [];
    const failing: FetchLike = (_url, init) => {
      models.push((JSON.parse(init.body) as { model: string }).model);
      return Promise.resolve(new Response("upstream down", { status: 500 }));
    };
    const { app: a, lines } = await build(
      { ...ENABLED, fallbackModel: "test/fallback" },
      { fetch: failing },
    );
    const evs = events((await chat(a, "What is YourTal?")).body);
    expect(names(evs)).toEqual(["meta", "error"]);
    expect(evs[1]?.data).toEqual({ code: "unavailable", text: ERROR_TEXT.unavailable });
    expect(models).toEqual(["test/model", "test/fallback"]);
    expect(answers(lines)[0]).toMatchObject({ route: "error", code: "unavailable" });
  });

  it("keeps the stream alive with pings while the model is slow", async () => {
    const llm = fakeLlm(async function* () {
      await wait(120);
      yield* say("Ok.");
    });
    const { app: a } = await build(ENABLED, { llm, pingMs: 20 });
    const res = await chat(a, "What is YourTal?");
    expect(res.body).toContain(": ping");
  });
});

describe("a visitor leaving mid-answer", () => {
  it("aborts the model call and logs it as aborted", async () => {
    let aborted = false;
    const llm = fakeLlm(async function* (args) {
      for (let i = 0; i < 400; i++) {
        if (args.signal?.aborted === true) {
          aborted = true;
          return;
        }
        yield { type: "delta", text: `word${String(i)} ` };
        await wait(10);
      }
    });
    const { app: a, lines } = await build(ENABLED, { llm });
    await a.listen({ port: 0, host: "127.0.0.1" });
    const { port } = a.server.address() as AddressInfo;
    await new Promise<void>((resolve, reject) => {
      const req = httpRequest(
        { host: "127.0.0.1", port, method: "POST", path: CHAT, headers: JSON_GATE },
        (res) => {
          res.once("data", () => {
            req.destroy();
            resolve();
          });
        },
      );
      req.on("error", (e: NodeJS.ErrnoException) => {
        if (e.code !== "ECONNRESET") reject(e);
      });
      req.end(chatBody("Tell me everything about YourTal"));
    });
    for (let i = 0; i < 200 && answers(lines).length === 0; i++) await wait(10);
    expect(aborted).toBe(true);
    expect(answers(lines)[0]).toMatchObject({ route: "error", code: "aborted" });
  });
});
