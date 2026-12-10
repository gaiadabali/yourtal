import {
  AVATAR_INBOX_BODY_MAX,
  AVATAR_INBOX_PAGE_SIZE,
  avatarInboxChannelSchema,
  avatarInboxSourceSchema,
} from "@yourtal/contracts/avatar/avatar-inbox";
import type {
  AvatarInboxChannel,
  AvatarInboxForwardResult,
  AvatarInboxItem,
  AvatarInboxPage,
  AvatarInboxSource,
} from "@yourtal/contracts/avatar/avatar-inbox";
import type { AvatarRegion } from "../contacts/avatar-contact-provider";
import { decodeInboxCursor, encodeInboxCursor } from "./avatar-inbox.cursor";
import type { AvatarInboxStore, InboxItemRecord } from "./avatar-inbox.store";

/** What a later ticket (a notice, a parcel, a business message, a vendor) hands over to write. */
export interface CreateInboxItemInput {
  readonly userId: string;
  readonly region: AvatarRegion;
  readonly channel: AvatarInboxChannel;
  readonly senderLabel: string;
  readonly businessId?: string | null;
  readonly subject?: string;
  readonly body: string;
  /**
   * True while the contact it reached is demo. Take it from `isSimulatedContactProvider` (the
   * avatar's `contactsProvider`) or from the provider's draft; never default it to false.
   */
  readonly simulated: boolean;
  readonly source: AvatarInboxSource;
  /** Makes the write once-only per member: a repeat writes nothing and returns the first item. */
  readonly dedupeKey?: string;
}

export const toInboxItem = (record: InboxItemRecord): AvatarInboxItem => ({
  id: record.id,
  channel: record.channel,
  senderLabel: record.senderLabel,
  subject: record.subject,
  body: record.body,
  simulated: record.simulated,
  source: record.source,
  state: record.state,
  createdAt: record.createdAt.toISOString(),
});

/**
 * The avatar's inbox: what reached its demo number and P.O. Box. Every read and change is keyed on
 * the owner's `userId`, so another member's id is simply not found. Exported from `AvatarModule` so
 * notices, parcel items and business messages write through `create`.
 */
export class AvatarInboxService {
  constructor(private readonly store: AvatarInboxStore) {}

  /** A page of the member's items, newest first; `cursor` is what the last page returned. */
  async list(userId: string, cursor?: string): Promise<AvatarInboxPage> {
    const after = cursor === undefined ? null : decodeInboxCursor(cursor);
    const [rows, unread] = await Promise.all([
      this.store.list(userId, after, AVATAR_INBOX_PAGE_SIZE + 1),
      this.store.unreadCount(userId),
    ]);
    const page = rows.slice(0, AVATAR_INBOX_PAGE_SIZE);
    const last = page[page.length - 1];
    const hasMore = rows.length > AVATAR_INBOX_PAGE_SIZE && last !== undefined;
    return {
      available: true,
      items: page.map(toInboxItem),
      nextCursor: hasMore ? encodeInboxCursor({ createdKey: last.createdKey, id: last.id }) : null,
      unread,
    };
  }

  /** Reading again changes nothing. A discarded or someone else's item is null (not found). */
  async markRead(userId: string, id: string): Promise<AvatarInboxItem | null> {
    const moved = await this.store.transition(userId, id, ["unread"], "read");
    if (moved !== null) return toInboxItem(moved);
    const current = await this.store.find(userId, id);
    return current === null || current.state === "discarded" ? null : toInboxItem(current);
  }

  /** Idempotent: true for the member's own item (already discarded or not), false for any other. */
  async discard(userId: string, id: string): Promise<boolean> {
    const moved = await this.store.transition(
      userId,
      id,
      ["unread", "read", "forward_requested"],
      "discarded",
    );
    if (moved !== null) return true;
    return (await this.store.find(userId, id)) !== null;
  }

  /**
   * A demo item has nothing to forward (nothing was posted or sent) and is left as it is. A real
   * one goes to `forward_requested`, and asking again answers the same.
   */
  async forward(userId: string, id: string): Promise<AvatarInboxForwardResult | null> {
    const current = await this.store.find(userId, id);
    if (current === null || current.state === "discarded") return null;
    if (current.simulated) {
      return {
        forwarded: false,
        reason: "demo_nothing_to_forward",
        item: toInboxItem(current),
      };
    }
    const moved = await this.store.transition(userId, id, ["unread", "read"], "forward_requested");
    return { forwarded: true, reason: null, item: toInboxItem(moved ?? current) };
  }

  /** The one writer. A repeated `dedupeKey` writes nothing and returns the existing item. */
  async create(
    input: CreateInboxItemInput,
  ): Promise<{ readonly item: AvatarInboxItem; readonly created: boolean }> {
    const subject = input.subject ?? "";
    const senderLabel = input.senderLabel.trim();
    if (
      input.userId.length === 0 ||
      !avatarInboxChannelSchema.safeParse(input.channel).success ||
      !avatarInboxSourceSchema.safeParse(input.source).success ||
      senderLabel.length < 1 ||
      senderLabel.length > 120 ||
      subject.length > 200 ||
      input.body.length < 1 ||
      input.body.length > AVATAR_INBOX_BODY_MAX ||
      (input.dedupeKey !== undefined &&
        (input.dedupeKey.length < 1 || input.dedupeKey.length > 200))
    ) {
      throw new RangeError("avatar inbox: the item is empty or too long");
    }
    const { record, created } = await this.store.insert({
      userId: input.userId,
      region: input.region,
      channel: input.channel,
      senderLabel,
      businessId: input.businessId ?? null,
      subject,
      body: input.body,
      simulated: input.simulated,
      source: input.source,
      dedupeKey: input.dedupeKey ?? null,
    });
    return { item: toInboxItem(record), created };
  }
}
