import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ASSISTANT_BRANDS,
  CHAT_EVENT_SCHEMAS,
  CHAT_EVENTS,
  assistantPath,
  chatRequestSchema,
  deltaEventSchema,
  parseSse,
} from "./chat";

const isEventName = (name: string): name is keyof typeof CHAT_EVENT_SCHEMAS =>
  Object.hasOwn(CHAT_EVENT_SCHEMAS, name);

const golden = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "golden-greeting.sse"),
  "utf8",
);

describe("the assistant wire contract", () => {
  it("has one brand and fixed paths", () => {
    expect(ASSISTANT_BRANDS).toEqual(["yorti"]);
    expect(assistantPath("yorti", "status")).toBe("/api/assistant/yorti/status");
    expect(assistantPath("yorti", "chat")).toBe("/api/assistant/yorti/chat");
  });

  it("parses the golden greeting stream, every event valid and in order", () => {
    const events = parseSse(golden);
    expect(events.map((e) => e.event)).toEqual([
      "meta",
      "delta",
      "delta",
      "delta",
      "delta",
      "delta",
      "delta",
      "actions",
      "done",
    ]);
    for (const e of events) {
      expect(CHAT_EVENTS).toContain(e.event);
      expect(isEventName(e.event), e.event).toBe(true);
      if (isEventName(e.event)) {
        expect(CHAT_EVENT_SCHEMAS[e.event].safeParse(e.data).success, e.event).toBe(true);
      }
    }
    const text = events
      .filter((e) => e.event === "delta")
      .map((e) => deltaEventSchema.parse(e.data).t)
      .join("");
    expect(text).toMatch(/^G'day, I'm YORTI\./);
  });

  it("drops comments and pings, and joins CRLF streams", () => {
    const body = ': ping\r\n\r\nevent: delta\r\ndata: {"t":"a"}\r\n\r\n: ping\n\n';
    expect(parseSse(body)).toEqual([{ event: "delta", data: { t: "a" } }]);
  });

  it("takes a well-formed request and refuses a bad one", () => {
    const ok = {
      sessionId: "0b7e6f1e-2f5c-4c1e-9a77-7d9f3b1f2a10",
      page: { path: "/" },
      messages: [{ role: "user", content: "How do I join?" }],
      hp: "",
    };
    expect(chatRequestSchema.safeParse(ok).success).toBe(true);
    expect(chatRequestSchema.safeParse({ ...ok, sessionId: "nope" }).success).toBe(false);
    expect(chatRequestSchema.safeParse({ ...ok, messages: [] }).success).toBe(false);
    expect(
      chatRequestSchema.safeParse({ ...ok, messages: [{ role: "system", content: "x" }] }).success,
    ).toBe(false);
  });
});
