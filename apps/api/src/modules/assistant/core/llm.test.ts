import { describe, expect, it } from "vitest";
import { LlmError, OPENROUTER_URL, ROUTING, createLlm } from "./llm";
import type { ChatMessage, FetchLike, LlmEvent, LlmOptions, LlmParams } from "./llm";

// Built at run time so the scanners do not read a test value as a real key.
const KEY = ["sk", "or", "test", "key", "123456"].join("-");
const MESSAGES: ChatMessage[] = [
  { role: "system", content: "You are a test." },
  { role: "user", content: "Hello" },
];
const PARAMS: LlmParams = { max_tokens: 321, temperature: 0.4 };

interface Call {
  url: string;
  headers: Record<string, string>;
  rawBody: string;
  body: Record<string, unknown>;
  signal: AbortSignal;
}

type Responder = () => Response | Promise<Response>;

function fakeFetch(responders: readonly Responder[]): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = (url, init) => {
    calls.push({
      url,
      headers: init.headers,
      rawBody: init.body,
      body: JSON.parse(init.body) as Record<string, unknown>,
      signal: init.signal,
    });
    const next = responders[calls.length - 1];
    if (next === undefined) return Promise.reject(new Error("no responder for this call"));
    return Promise.resolve(next());
  };
  return { fetchFn, calls };
}

/** A streaming Response that emits each string as one chunk, then closes. */
function sse(chunks: readonly string[]): Responder {
  return () => {
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const c of chunks) controller.enqueue(encoder.encode(c));
          controller.close();
        },
      }),
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    );
  };
}

/** A streaming Response that never sends anything and never ends. */
const silent: Responder = () =>
  new Response(
    new ReadableStream({
      start() {
        // Deliberately empty.
      },
    }),
    { status: 200 },
  );

const status =
  (code: number): Responder =>
  () =>
    new Response("upstream says no", { status: code });

const delta = (text: string): string =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
const USAGE =
  'data: {"model":"m","usage":{"prompt_tokens":5,"completion_tokens":2,"cost":0.0001},"choices":[]}\n\n';
const DONE = "data: [DONE]\n\n";
const GOOD = sse([delta("Hi"), delta(" there"), USAGE, DONE]);

function llmWith(
  fetchFn: FetchLike,
  extra: Partial<LlmOptions> = {},
): ReturnType<typeof createLlm> {
  return createLlm({
    apiKey: KEY,
    model: "primary",
    fallbackModel: "fallback",
    referer: "https://site.example.test",
    title: "Test Title",
    fetch: fetchFn,
    timeouts: { firstTokenMs: 2000, totalMs: 5000 },
    retryDelayMs: 0,
    ...extra,
  });
}

async function settle(
  gen: AsyncGenerator<LlmEvent, void, void>,
): Promise<{ events: LlmEvent[]; error: unknown }> {
  const events: LlmEvent[] = [];
  try {
    for await (const ev of gen) events.push(ev);
  } catch (error) {
    return { events, error };
  }
  return { events, error: undefined };
}

async function go(
  fetchFn: FetchLike,
  extra: Partial<LlmOptions> = {},
): Promise<{ events: LlmEvent[]; error: unknown }> {
  return settle(llmWith(fetchFn, extra).stream({ messages: MESSAGES, params: PARAMS }));
}

describe("createLlm request", () => {
  it("posts to the OpenRouter URL with the brand's headers and the bearer key", async () => {
    const { fetchFn, calls } = fakeFetch([GOOD]);
    const { error } = await go(fetchFn);
    expect(error).toBeUndefined();
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.url).toBe(OPENROUTER_URL);
    expect(call?.headers["Authorization"]).toBe(`Bearer ${KEY}`);
    expect(call?.headers["HTTP-Referer"]).toBe("https://site.example.test");
    expect(call?.headers["X-Title"]).toBe("Test Title");
  });

  it("uses a custom url when one is given", async () => {
    const { fetchFn, calls } = fakeFetch([GOOD]);
    await go(fetchFn, { url: "https://gateway.example.test/v1/chat" });
    expect(calls[0]?.url).toBe("https://gateway.example.test/v1/chat");
  });

  it("keeps the key out of the body", async () => {
    const { fetchFn, calls } = fakeFetch([GOOD]);
    await go(fetchFn);
    expect(calls[0]?.rawBody).not.toContain(KEY);
    const others = Object.entries(calls[0]?.headers ?? {}).filter(([k]) => k !== "Authorization");
    for (const [, value] of others) expect(value).not.toContain(KEY);
  });

  it("sends the model, stream, params, messages and the privacy routing", async () => {
    const { fetchFn, calls } = fakeFetch([GOOD]);
    await go(fetchFn);
    const body = calls[0]?.body;
    expect(body?.["model"]).toBe("primary");
    expect(body?.["stream"]).toBe(true);
    expect(body?.["max_tokens"]).toBe(321);
    expect(body?.["temperature"]).toBe(0.4);
    expect(body?.["messages"]).toEqual(MESSAGES);
    expect(body?.["provider"]).toEqual(ROUTING);
    expect(body?.["provider"]).toMatchObject({ data_collection: "deny" });
    expect(body?.["usage"]).toEqual({ include: true });
  });
});

describe("createLlm stream", () => {
  it("yields the deltas in order, then one usage event", async () => {
    const { fetchFn } = fakeFetch([GOOD]);
    const { events, error } = await go(fetchFn);
    expect(error).toBeUndefined();
    expect(events).toEqual([
      { type: "delta", text: "Hi" },
      { type: "delta", text: " there" },
      {
        type: "usage",
        usage: { prompt_tokens: 5, completion_tokens: 2, cost: 0.0001 },
        model: "m",
      },
    ]);
  });

  it("reports the requested model and null usage when the stream names neither", async () => {
    const { fetchFn } = fakeFetch([sse([delta("Hi"), DONE])]);
    const { events } = await go(fetchFn);
    expect(events.at(-1)).toEqual({ type: "usage", usage: null, model: "primary" });
  });

  it("reassembles a line split across chunks and ignores comments and junk", async () => {
    const line = delta("Hello");
    const { fetchFn } = fakeFetch([
      sse([": keep-alive\n\n", "data: not json\n\n", line.slice(0, 20), line.slice(20), DONE]),
    ]);
    const { events } = await go(fetchFn);
    expect(events.filter((e) => e.type === "delta")).toEqual([{ type: "delta", text: "Hello" }]);
  });

  it("does not yield empty deltas", async () => {
    const empty = 'data: {"choices":[{"delta":{"content":""}}]}\n\n';
    const { fetchFn } = fakeFetch([sse([empty, delta("A"), DONE])]);
    const { events } = await go(fetchFn);
    expect(events.filter((e) => e.type === "delta")).toHaveLength(1);
  });
});

describe("createLlm retry", () => {
  it("retries a 500 once on the fallback model and then succeeds", async () => {
    const { fetchFn, calls } = fakeFetch([status(500), GOOD]);
    const { events, error } = await go(fetchFn);
    expect(error).toBeUndefined();
    expect(calls).toHaveLength(2);
    expect(calls[0]?.body["model"]).toBe("primary");
    expect(calls[1]?.body["model"]).toBe("fallback");
    expect(events.filter((e) => e.type === "delta")).toHaveLength(2);
  });

  it("retries a 429", async () => {
    const { fetchFn, calls } = fakeFetch([status(429), GOOD]);
    const { error } = await go(fetchFn);
    expect(error).toBeUndefined();
    expect(calls).toHaveLength(2);
  });

  it("retries on the same model when no fallback is set", async () => {
    const { fetchFn, calls } = fakeFetch([status(503), GOOD]);
    const { error } = await go(fetchFn, { fallbackModel: "" });
    expect(error).toBeUndefined();
    expect(calls[1]?.body["model"]).toBe("primary");
  });

  it("throws an LlmError after two failures", async () => {
    const { fetchFn, calls } = fakeFetch([status(500), status(502)]);
    const { events, error } = await go(fetchFn);
    expect(events).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ code: "upstream_status", status: 502 });
  });

  it("does not retry a 4xx other than 429", async () => {
    const { fetchFn, calls } = fakeFetch([status(400), GOOD]);
    const { error } = await go(fetchFn);
    expect(calls).toHaveLength(1);
    expect(error).toMatchObject({ code: "upstream_status", status: 400 });
  });

  it("retries a network error", async () => {
    const { fetchFn, calls } = fakeFetch([
      () => {
        throw new Error("socket hang up");
      },
      GOOD,
    ]);
    const { error } = await go(fetchFn);
    expect(error).toBeUndefined();
    expect(calls).toHaveLength(2);
  });

  it("fails with upstream_error when the stream carries no text", async () => {
    const { fetchFn, calls } = fakeFetch([sse([DONE]), sse([DONE])]);
    const { error } = await go(fetchFn);
    expect(calls).toHaveLength(2);
    expect(error).toMatchObject({ code: "upstream_error" });
  });

  it("retries an upstream error object sent before the first token", async () => {
    const failing = sse(['data: {"error":{"message":"overloaded","code":529}}\n\n']);
    const { fetchFn, calls } = fakeFetch([failing, GOOD]);
    const { error } = await go(fetchFn);
    expect(error).toBeUndefined();
    expect(calls).toHaveLength(2);
  });

  it("does not retry an in-stream refusal such as 402 (out of credit): one fetch", async () => {
    const refused = sse(['data: {"error":{"message":"insufficient credits","code":402}}\n\n']);
    const { fetchFn, calls } = fakeFetch([refused, GOOD]);
    const { error } = await go(fetchFn);
    expect(calls).toHaveLength(1);
    expect(error).toMatchObject({ code: "upstream_error", status: 402 });
  });

  it("retries an in-stream 429 and an error object with no code", async () => {
    for (const body of [
      'data: {"error":{"message":"slow down","code":429}}\n\n',
      'data: {"error":{"message":"overloaded"}}\n\n',
    ]) {
      const { fetchFn, calls } = fakeFetch([sse([body]), GOOD]);
      const { error } = await go(fetchFn);
      expect(error, body).toBeUndefined();
      expect(calls).toHaveLength(2);
    }
  });

  it("never retries after the first token", async () => {
    const failing = sse([delta("Partial"), 'data: {"error":{"message":"boom"}}\n\n']);
    const { fetchFn, calls } = fakeFetch([failing, GOOD]);
    const { events, error } = await go(fetchFn);
    expect(calls).toHaveLength(1);
    expect(events).toEqual([{ type: "delta", text: "Partial" }]);
    expect(error).toMatchObject({ code: "upstream_error" });
  });
});

describe("createLlm abort and timeouts", () => {
  it("stops a stream that never ends when the caller aborts", async () => {
    const { fetchFn, calls } = fakeFetch([silent]);
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      ctl.abort();
    }, 30);
    const { events, error } = await settle(
      llmWith(fetchFn).stream({ messages: MESSAGES, params: PARAMS, signal: ctl.signal }),
    );
    clearTimeout(timer);
    expect(events).toEqual([]);
    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ code: "aborted" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.signal.aborted).toBe(true);
  }, 3000);

  it("stops after the first token when the caller aborts mid-stream", async () => {
    const encoder = new TextEncoder();
    const { fetchFn } = fakeFetch([
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(delta("One")));
            },
          }),
        ),
    ]);
    const ctl = new AbortController();
    const events: LlmEvent[] = [];
    let error: unknown;
    try {
      for await (const ev of llmWith(fetchFn).stream({
        messages: MESSAGES,
        params: PARAMS,
        signal: ctl.signal,
      })) {
        events.push(ev);
        ctl.abort();
      }
    } catch (e) {
      error = e;
    }
    expect(events).toEqual([{ type: "delta", text: "One" }]);
    expect(error).toMatchObject({ code: "aborted" });
  }, 3000);

  it("throws aborted without calling upstream when the signal is already aborted", async () => {
    const { fetchFn, calls } = fakeFetch([GOOD]);
    const ctl = new AbortController();
    ctl.abort();
    const { error } = await settle(
      llmWith(fetchFn).stream({ messages: MESSAGES, params: PARAMS, signal: ctl.signal }),
    );
    expect(error).toMatchObject({ code: "aborted" });
    expect(calls).toHaveLength(0);
  });

  it("times out on a first token that never comes, after one retry", async () => {
    const { fetchFn, calls } = fakeFetch([silent, silent]);
    const { events, error } = await go(fetchFn, { timeouts: { firstTokenMs: 50, totalMs: 2000 } });
    expect(events).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ code: "timeout", phase: "first" });
  }, 3000);

  it("recovers when the retry after a first-token timeout answers", async () => {
    const { fetchFn, calls } = fakeFetch([silent, GOOD]);
    const { events, error } = await go(fetchFn, { timeouts: { firstTokenMs: 50, totalMs: 2000 } });
    expect(error).toBeUndefined();
    expect(calls[1]?.body["model"]).toBe("fallback");
    expect(events.filter((e) => e.type === "delta")).toHaveLength(2);
  }, 3000);

  it("stops at the total timeout when the stream stalls after a token", async () => {
    const encoder = new TextEncoder();
    const { fetchFn, calls } = fakeFetch([
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(delta("Start")));
            },
          }),
        ),
    ]);
    const { events, error } = await go(fetchFn, { timeouts: { firstTokenMs: 1000, totalMs: 80 } });
    expect(calls).toHaveLength(1);
    expect(events).toEqual([{ type: "delta", text: "Start" }]);
    expect(error).toMatchObject({ code: "timeout", phase: "total" });
  }, 3000);
});

describe("LlmError", () => {
  it("carries a code, status and phase", () => {
    const e = new LlmError("timeout", "slow", { status: 504, phase: "first" });
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("LlmError");
    expect(e.code).toBe("timeout");
    expect(e.status).toBe(504);
    expect(e.phase).toBe("first");
    expect(new LlmError("aborted", "x").status).toBeUndefined();
  });
});
