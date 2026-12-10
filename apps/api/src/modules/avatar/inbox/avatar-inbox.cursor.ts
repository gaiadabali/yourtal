/**
 * The inbox's opaque cursor: where the last page ended, as (created_at, id). `createdKey` is the
 * timestamp with its microseconds (a JS Date keeps only milliseconds, and two items written in the
 * same millisecond would otherwise be skipped or repeated between pages).
 */
export interface InboxCursor {
  readonly createdKey: string;
  readonly id: string;
}

/** A cursor the member's client made up or altered. */
export class InvalidInboxCursorError extends Error {
  constructor() {
    super("avatar inbox: invalid cursor");
  }
}

const KEY_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeInboxCursor(cursor: InboxCursor): string {
  return Buffer.from(JSON.stringify([cursor.createdKey, cursor.id]), "utf8").toString("base64url");
}

/** Anything that is not exactly what `encodeInboxCursor` makes is refused, never guessed at. */
export function decodeInboxCursor(value: string): InboxCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new InvalidInboxCursorError();
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) throw new InvalidInboxCursorError();
  const [createdKey, id] = parsed as unknown[];
  if (
    typeof createdKey !== "string" ||
    typeof id !== "string" ||
    !KEY_PATTERN.test(createdKey) ||
    !UUID_PATTERN.test(id)
  ) {
    throw new InvalidInboxCursorError();
  }
  return { createdKey, id };
}
