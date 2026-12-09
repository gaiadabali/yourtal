/**
 * Server-sent events on the raw Node response (docs/32 §2.1). One JSON object per event on one line; writes
 * after close are ignored, because the visitor may leave at any moment. Fastify's reply is hijacked first, so
 * nothing else ever writes to this response.
 */

/** The part of `http.ServerResponse` the assistant uses. */
export interface RawResponse {
  writeHead(status: number, headers: Record<string, string | number>): unknown;
  write(chunk: string): boolean;
  end(chunk?: string): unknown;
  on(event: "close", fn: () => void): unknown;
  off(event: "close", fn: () => void): unknown;
  flushHeaders?(): void;
  readonly headersSent: boolean;
  readonly writableEnded: boolean;
  readonly writableFinished?: boolean;
  readonly destroyed: boolean;
}

export interface Sse {
  send(event: string, data: unknown): boolean;
  comment(text?: string): boolean;
  close(): void;
  readonly closed: boolean;
}

/** Every response this module writes carries these two. */
export const BASE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
});

export const SSE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  ...BASE_HEADERS,
  "Content-Type": "text/event-stream; charset=utf-8",
  // nginx must not buffer the stream (the vhost also sets proxy_buffering off).
  "X-Accel-Buffering": "no",
  Connection: "keep-alive",
});

export function openSse(res: RawResponse): Sse {
  let closed = false;
  const onClose = (): void => {
    closed = true;
  };
  res.on("close", onClose);
  res.writeHead(200, { ...SSE_HEADERS });
  res.flushHeaders?.();
  const write = (chunk: string): boolean => {
    if (closed || res.writableEnded || res.destroyed) return false;
    try {
      res.write(chunk);
      return true;
    } catch {
      closed = true;
      return false;
    }
  };
  return {
    send(event, data) {
      // JSON.stringify never emits a raw newline, so `data:` is exactly one line.
      return write(`event: ${event.replace(/[\r\n]+/g, "")}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    comment(text = "ping") {
      return write(`: ${text.replace(/[\r\n]+/g, " ")}\n\n`);
    },
    close() {
      if (closed) return;
      closed = true;
      res.off("close", onClose);
      try {
        if (!res.writableEnded) res.end();
      } catch {
        // Already gone.
      }
    },
    get closed() {
      return closed || res.writableEnded || res.destroyed;
    },
  };
}

/** A JSON answer on the raw response (errors before any stream, and status). */
export function sendJson(
  res: RawResponse,
  status: number,
  body: unknown,
  extra: Readonly<Record<string, string>> = {},
): void {
  if (res.headersSent || res.writableEnded) return;
  const text = JSON.stringify(body);
  res.writeHead(status, {
    ...BASE_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    ...extra,
  });
  res.end(text);
}
