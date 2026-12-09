/**
 * The OpenRouter streaming client (docs/32 §2.5). `stream()` yields `{type: "delta", text}` for each piece of
 * answer text (never reasoning), then `{type: "usage"}`. Before the first token ONE retry is made (429, 5xx,
 * network error, first-token timeout, an upstream error object), on `fallbackModel` when set. After the first
 * token nothing is retried. Aborting the caller's signal cancels the upstream request at once.
 *
 * The key arrives as an argument (the config reads only `YT_ASSISTANT_OPENROUTER_API_KEY`), is held in this
 * closure and is written only into the Authorization header; no error message here carries it or any header.
 * The referer and title are the brand's own.
 */

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export type LlmErrorCode = "upstream_status" | "timeout" | "aborted" | "upstream_error";

export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly status: number | undefined;
  readonly phase: "first" | "total" | undefined;
  constructor(
    code: LlmErrorCode,
    message: string,
    extra: { status?: number; phase?: "first" | "total" } = {},
  ) {
    super(message);
    this.name = "LlmError";
    this.code = code;
    this.status = extra.status;
    this.phase = extra.phase;
  }
}

export interface ChatMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}
export interface LlmParams {
  readonly max_tokens: number;
  readonly temperature: number;
}
export interface LlmUsage {
  readonly prompt_tokens?: number;
  readonly completion_tokens?: number;
  readonly cost?: number;
}
export type LlmEvent =
  | { readonly type: "delta"; readonly text: string }
  | { readonly type: "usage"; readonly usage: LlmUsage | null; readonly model: string };

export interface Llm {
  stream(args: {
    messages: readonly ChatMessage[];
    params: LlmParams;
    signal?: AbortSignal;
  }): AsyncGenerator<LlmEvent, void, void>;
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<Response>;

export interface LlmOptions {
  readonly apiKey: string;
  readonly model: string;
  readonly fallbackModel?: string;
  readonly referer: string;
  readonly title: string;
  readonly fetch?: FetchLike;
  readonly timeouts?: { readonly firstTokenMs: number; readonly totalMs: number };
  readonly retryDelayMs?: number;
  readonly url?: string;
}

/** The part of a web-stream reader used here (structural: no DOM lib in this tsconfig). */
interface StreamReader {
  read(): Promise<{ done: boolean; value?: Uint8Array | undefined }>;
  cancel(): Promise<void>;
}

/** Fastest provider first, and only providers that do not keep prompts. */
export const ROUTING = Object.freeze({
  sort: "latency",
  data_collection: "deny",
  allow_fallbacks: true,
});

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new LlmError("aborted", "aborted during retry delay"));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new LlmError("aborted", "aborted during retry delay"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Reads one SSE `data:` line from OpenRouter; throws on an error object. */
function readLine(
  line: string,
  into: { usage: LlmUsage | null; model: string; done: boolean },
): string | null {
  if (!line.startsWith("data:")) return null;
  const payload = line.slice(5).trim();
  if (payload === "") return null;
  if (payload === "[DONE]") {
    into.done = true;
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(payload);
  } catch {
    return null;
  }
  if (typeof json !== "object" || json === null) return null;
  const obj = json as Record<string, unknown>;
  if (obj["error"] !== undefined && obj["error"] !== null) {
    const e = obj["error"];
    const detail: unknown = typeof e === "object" ? (e as { message?: unknown }).message : e;
    const msg = typeof detail === "string" ? detail : "upstream error";
    const code = typeof e === "object" ? (e as { code?: unknown }).code : undefined;
    throw new LlmError(
      "upstream_error",
      msg.slice(0, 200),
      typeof code === "number" ? { status: code } : {},
    );
  }
  if (typeof obj["usage"] === "object" && obj["usage"] !== null) into.usage = obj["usage"];
  if (typeof obj["model"] === "string") into.model = obj["model"];
  const choices = obj["choices"] as { delta?: { content?: unknown } }[] | undefined;
  const content = choices?.[0]?.delta?.content;
  return typeof content === "string" && content !== "" ? content : null;
}

export function createLlm(options: LlmOptions): Llm {
  const fetchImpl: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const timeouts = options.timeouts ?? { firstTokenMs: 7_000, totalMs: 25_000 };
  const retryDelayMs = options.retryDelayMs ?? 400;
  const url = options.url ?? OPENROUTER_URL;
  /** Overloaded or failing upstream: worth one more try. A refusal (402 credit, 400, 401) is not. */
  const retryStatus = (status: number | undefined): boolean =>
    status === undefined || status === 429 || status >= 500;
  const retryable = (e: LlmError): boolean =>
    e.code === "upstream_status"
      ? e.status !== undefined && retryStatus(e.status)
      : e.code === "timeout"
        ? e.phase === "first"
        : e.code === "upstream_error" && retryStatus(e.status);

  return {
    async *stream({ messages, params, signal }) {
      if (signal?.aborted === true) throw new LlmError("aborted", "aborted before start");
      const total = new AbortController();
      const fired = { total: false };
      const totalTimer = setTimeout(() => {
        fired.total = true;
        total.abort();
      }, timeouts.totalMs);
      const onCallerAbort = (): void => total.abort();
      signal?.addEventListener("abort", onCallerAbort, { once: true });

      async function* attempt(model: string): AsyncGenerator<LlmEvent, void, void> {
        const ctl = new AbortController();
        const first = { fired: false };
        const link = (): void => ctl.abort();
        total.signal.addEventListener("abort", link, { once: true });
        if (total.signal.aborted) ctl.abort();
        const firstTimer = setTimeout(() => {
          first.fired = true;
          ctl.abort();
        }, timeouts.firstTokenMs);
        // Rejects when the attempt is aborted, so a pending read can never hang.
        const aborted = new Promise<never>((_resolve, reject) => {
          const fire = (): void => reject(new Error("attempt aborted"));
          if (ctl.signal.aborted) fire();
          else ctl.signal.addEventListener("abort", fire, { once: true });
        });
        aborted.catch(() => undefined);
        const classify = (e: unknown): LlmError => {
          if (e instanceof LlmError) return e;
          if (signal?.aborted === true) return new LlmError("aborted", "aborted by caller");
          if (fired.total) return new LlmError("timeout", "total timeout", { phase: "total" });
          if (first.fired)
            return new LlmError("timeout", "first token timeout", { phase: "first" });
          return new LlmError(
            "upstream_error",
            e instanceof Error ? e.message.slice(0, 200) : "error",
          );
        };
        let reader: StreamReader | undefined;
        try {
          let res: Response;
          try {
            res = await Promise.race([
              fetchImpl(url, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${options.apiKey}`,
                  "Content-Type": "application/json",
                  Accept: "text/event-stream",
                  "HTTP-Referer": options.referer,
                  "X-Title": options.title,
                },
                body: JSON.stringify({
                  model,
                  messages,
                  stream: true,
                  max_tokens: params.max_tokens,
                  temperature: params.temperature,
                  top_p: 0.9,
                  reasoning: { effort: "low", exclude: true },
                  usage: { include: true },
                  provider: ROUTING,
                }),
                signal: ctl.signal,
              }),
              aborted,
            ]);
          } catch (e) {
            throw classify(e);
          }
          if (!res.ok) {
            await res.body?.cancel().catch(() => undefined);
            throw new LlmError("upstream_status", `upstream status ${String(res.status)}`, {
              status: res.status,
            });
          }
          if (res.body === null) throw new LlmError("upstream_error", "empty body");
          reader = res.body.getReader();
          const decoder = new TextDecoder("utf-8");
          const state = { usage: null as LlmUsage | null, model, done: false };
          const isDone = (): boolean => state.done;
          let buffer = "";
          let gotToken = false;
          while (!state.done) {
            let chunk: { done: boolean; value?: Uint8Array | undefined };
            try {
              chunk = await Promise.race([reader.read(), aborted]);
            } catch (e) {
              throw classify(e);
            }
            if (chunk.done) {
              buffer += decoder.decode();
              break;
            }
            buffer += decoder.decode(chunk.value, { stream: true });
            let nl = buffer.indexOf("\n");
            // readLine sets state.done on [DONE]; read through a function so the check is not narrowed away.
            while (!isDone() && nl !== -1) {
              const text = readLine(buffer.slice(0, nl).replace(/\r$/, ""), state);
              buffer = buffer.slice(nl + 1);
              if (text !== null) {
                if (!gotToken) clearTimeout(firstTimer);
                gotToken = true;
                yield { type: "delta", text };
              }
              nl = buffer.indexOf("\n");
            }
          }
          if (!state.done && buffer.trim() !== "") {
            const text = readLine(buffer.replace(/\r$/, ""), state);
            if (text !== null) {
              gotToken = true;
              yield { type: "delta", text };
            }
          }
          if (!gotToken) throw new LlmError("upstream_error", "upstream returned no text");
          yield { type: "usage", usage: state.usage, model: state.model };
        } finally {
          clearTimeout(firstTimer);
          total.signal.removeEventListener("abort", link);
          ctl.abort();
          await reader?.cancel().catch(() => undefined);
        }
      }

      let yielded = false;
      try {
        for (let n = 0; n < 2; n++) {
          const model = n === 0 ? options.model : options.fallbackModel || options.model;
          try {
            for await (const ev of attempt(model)) {
              if (ev.type === "delta") yielded = true;
              yield ev;
            }
            return;
          } catch (e) {
            const err = e instanceof LlmError ? e : new LlmError("upstream_error", "error");
            if (yielded || n === 1 || !retryable(err) || total.signal.aborted) throw err;
            try {
              await wait(retryDelayMs, total.signal);
            } catch {
              throw fired.total
                ? new LlmError("timeout", "total timeout", { phase: "total" })
                : new LlmError("aborted", "aborted by caller");
            }
          }
        }
      } finally {
        clearTimeout(totalTimer);
        signal?.removeEventListener("abort", onCallerAbort);
        total.abort();
      }
    },
  };
}
