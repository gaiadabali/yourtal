import * as z from "zod";

/**
 * The website assistant's wire contract (docs/32-yorti-assistant.md). YORTI answers anonymous visitors on the
 * YourTal website, same-origin through nginx; nothing here carries an account, a member or a database id.
 *
 *   GET  /api/assistant/<brand>/status   {"ok": true|false}, Cache-Control: no-store
 *   POST /api/assistant/<brand>/chat     a ChatRequest; answers text/event-stream with the events below
 *
 * Brands are a closed list: any other path segment is a 404. The website keeps a copy of these types and of the
 * golden stream in `golden-greeting.sse` beside this file; both repos parse that fixture in a test.
 */

export const ASSISTANT_BRANDS = ["yorti"] as const;
export type AssistantBrand = (typeof ASSISTANT_BRANDS)[number];

export const ASSISTANT_PREFIX = "/api/assistant";

export function assistantPath(brand: AssistantBrand, route: "status" | "chat"): string {
  return `${ASSISTANT_PREFIX}/${brand}/${route}`;
}

/** The request body cap (nginx enforces the same 16k) and what one message may hold after cleaning. */
export const CHAT_BODY_MAX_BYTES = 16 * 1024;
export const CHAT_MAX_MESSAGES = 24;
export const CHAT_USER_MAX_CHARS = 600;

/** Raw bounds only: the server cleans (NFKC, invisible characters) and then applies the 600 limit. */
export const chatRequestSchema = z.object({
  sessionId: z.uuid(),
  page: z.object({ path: z.string().max(400) }).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8_000),
      }),
    )
    .min(1)
    .max(CHAT_MAX_MESSAGES),
  /** The honeypot: an input people never see. Anything in it marks a form-filling bot. */
  hp: z.string().max(400).optional(),
});

export type ChatRequestBody = z.infer<typeof chatRequestSchema>;

export const ASSISTANT_CTAS = ["join", "business", "contact", "trust"] as const;
export type AssistantCta = (typeof ASSISTANT_CTAS)[number];

/** Error codes inside the stream; the widget shows the `text` that comes with each. */
export const CHAT_ERROR_CODES = ["rate_limited", "busy", "unavailable"] as const;
export type ChatErrorCode = (typeof CHAT_ERROR_CODES)[number];

/** In order: meta, then delta*, then an optional replace, then actions and done; or meta then error. */
export const CHAT_EVENTS = ["meta", "delta", "replace", "actions", "done", "error"] as const;
export type ChatEventName = (typeof CHAT_EVENTS)[number];

export const metaEventSchema = z.object({
  id: z.string().min(1).max(32),
  intent: z.string().max(40),
});
export const deltaEventSchema = z.object({ t: z.string() });
/** The whole answer so far is withdrawn and this text shown instead. */
export const replaceEventSchema = z.object({ text: z.string() });
export const actionsEventSchema = z.object({
  chips: z.array(z.string().max(60)).max(3),
  cta: z.enum(ASSISTANT_CTAS).optional(),
});
export const sourceSchema = z.object({ title: z.string(), url: z.string() });
export const doneEventSchema = z.object({
  sources: z.array(sourceSchema).max(3),
  ms: z.number().int().nonnegative(),
});
export const errorEventSchema = z.object({ code: z.enum(CHAT_ERROR_CODES), text: z.string() });

export type MetaEvent = z.infer<typeof metaEventSchema>;
export type DeltaEvent = z.infer<typeof deltaEventSchema>;
export type ReplaceEvent = z.infer<typeof replaceEventSchema>;
export type ActionsEvent = z.infer<typeof actionsEventSchema>;
export type DoneEvent = z.infer<typeof doneEventSchema>;
export type ErrorEvent = z.infer<typeof errorEventSchema>;
export type AnswerSource = z.infer<typeof sourceSchema>;

export const CHAT_EVENT_SCHEMAS = {
  meta: metaEventSchema,
  delta: deltaEventSchema,
  replace: replaceEventSchema,
  actions: actionsEventSchema,
  done: doneEventSchema,
  error: errorEventSchema,
} as const;

export const statusResponseSchema = z.object({ ok: z.boolean() });
export type StatusResponse = z.infer<typeof statusResponseSchema>;

/** JSON bodies outside the stream: 400 bad_request, 403 forbidden, 404 not_found, 413 too_large, 503 busy. */
export const ASSISTANT_HTTP_ERRORS = [
  "bad_request",
  "forbidden",
  "not_found",
  "too_large",
  "busy",
  "server_error",
] as const;
export type AssistantHttpError = (typeof ASSISTANT_HTTP_ERRORS)[number];

export interface ParsedSseEvent {
  readonly event: string;
  readonly data: unknown;
}

/** Splits an SSE body into events (comments and pings dropped). Shared by both repos' fixture tests. */
export function parseSse(body: string): ParsedSseEvent[] {
  const out: ParsedSseEvent[] = [];
  for (const block of body.replace(/\r\n/g, "\n").split("\n\n")) {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (data.length === 0) continue;
    const parsed: unknown = JSON.parse(data.join("\n"));
    out.push({ event, data: parsed });
  }
  return out;
}
