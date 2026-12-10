import { randomUUID } from "node:crypto";
import type { AvatarInboxState } from "@yourtal/contracts/avatar/avatar-inbox";
import type { InboxCursor } from "../inbox/avatar-inbox.cursor";
import type { AvatarInboxStore, InboxItemRecord, NewInboxItem } from "../inbox/avatar-inbox.store";

const descending = (a: string, b: string): number => (a < b ? 1 : a > b ? -1 : 0);

/** `PgAvatarInboxStore`'s rules in memory, for the service's unit tests. */
export class MemoryAvatarInboxStore implements AvatarInboxStore {
  readonly rows: InboxItemRecord[] = [];
  private readonly dedupe = new Map<string, string>();
  /** Each new item is one millisecond after the last unless a test sets a time. */
  next = new Date("2026-12-10T00:00:00.000Z");

  list(userId: string, after: InboxCursor | null, limit: number): Promise<InboxItemRecord[]> {
    const mine = this.rows
      .filter((row) => row.userId === userId && row.state !== "discarded")
      .sort((a, b) => descending(a.createdKey, b.createdKey) || descending(a.id, b.id))
      .filter(
        (row) =>
          after === null ||
          row.createdKey < after.createdKey ||
          (row.createdKey === after.createdKey && row.id < after.id),
      );
    return Promise.resolve(mine.slice(0, limit));
  }

  unreadCount(userId: string): Promise<number> {
    return Promise.resolve(
      this.rows.filter((row) => row.userId === userId && row.state === "unread").length,
    );
  }

  find(userId: string, id: string): Promise<InboxItemRecord | null> {
    return Promise.resolve(this.rows.find((r) => r.id === id && r.userId === userId) ?? null);
  }

  transition(
    userId: string,
    id: string,
    from: readonly AvatarInboxState[],
    to: AvatarInboxState,
  ): Promise<InboxItemRecord | null> {
    const index = this.rows.findIndex((r) => r.id === id && r.userId === userId);
    const row = this.rows[index];
    if (row === undefined || !from.includes(row.state)) return Promise.resolve(null);
    const moved = { ...row, state: to };
    this.rows[index] = moved;
    return Promise.resolve(moved);
  }

  insert(item: NewInboxItem): Promise<{ record: InboxItemRecord; created: boolean }> {
    if (item.dedupeKey !== null) {
      const id = this.dedupe.get(`${item.userId}:${item.dedupeKey}`);
      const existing = this.rows.find((row) => row.id === id);
      if (existing !== undefined) return Promise.resolve({ record: existing, created: false });
    }
    const createdAt = new Date(this.next);
    this.next = new Date(this.next.getTime() + 1);
    const record: InboxItemRecord = {
      id: randomUUID(),
      userId: item.userId,
      region: item.region,
      channel: item.channel,
      senderLabel: item.senderLabel,
      businessId: item.businessId,
      subject: item.subject,
      body: item.body,
      simulated: item.simulated,
      source: item.source,
      state: "unread",
      createdAt,
      createdKey: createdAt.toISOString().replace("Z", "000Z"),
    };
    this.rows.push(record);
    if (item.dedupeKey !== null) this.dedupe.set(`${item.userId}:${item.dedupeKey}`, record.id);
    return Promise.resolve({ record, created: true });
  }
}
