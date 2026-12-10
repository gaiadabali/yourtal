import { describe, expect, it } from "vitest";
import {
  InvalidInboxCursorError,
  decodeInboxCursor,
  encodeInboxCursor,
} from "./avatar-inbox.cursor";

const CURSOR = {
  createdKey: "2026-12-10T01:02:03.123456Z",
  id: "6f1c1c0e-5a3e-4d4b-9a40-0c3a3f6f9e11",
};

describe("the inbox cursor", () => {
  it("round-trips, keeping the microseconds", () => {
    expect(decodeInboxCursor(encodeInboxCursor(CURSOR))).toEqual(CURSOR);
  });

  it("is opaque: URL-safe text that does not show the timestamp or the id", () => {
    const text = encodeInboxCursor(CURSOR);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(text).not.toContain("2026");
    expect(text).not.toContain(CURSOR.id);
    expect(text.length).toBeLessThanOrEqual(200);
  });

  it.each([
    ["not base64 json", "!!!"],
    ["empty", ""],
    ["a json object", Buffer.from('{"a":1}').toString("base64url")],
    ["one element", Buffer.from('["2026-12-10T01:02:03Z"]').toString("base64url")],
    ["a bad time", Buffer.from(JSON.stringify(["yesterday", CURSOR.id])).toString("base64url")],
    [
      "a bad id",
      Buffer.from(JSON.stringify([CURSOR.createdKey, "1 OR 1=1"])).toString("base64url"),
    ],
    [
      "sql in the time",
      Buffer.from(JSON.stringify(["2026-12-10'; --", CURSOR.id])).toString("base64url"),
    ],
  ])("refuses %s", (_name, value) => {
    expect(() => decodeInboxCursor(value)).toThrow(InvalidInboxCursorError);
  });
});
