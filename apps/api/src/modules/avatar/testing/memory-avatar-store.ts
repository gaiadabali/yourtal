import { avatarNameKey } from "../naming/avatar-name";
import type { AvatarRegion } from "../contacts/avatar-contact-provider";
import type {
  AvatarRecord,
  AvatarStore,
  IssuedContacts,
  RegenWindow,
} from "../persistence/avatar.store";

interface MemoryRow extends AvatarRecord {
  readonly phoneRef: string | null;
  readonly poBoxRef: string | null;
}

/** `PgAvatarStore`'s rules in memory, for the service's unit tests. */
export class MemoryAvatarStore implements AvatarStore {
  readonly rows = new Map<string, MemoryRow>();
  readonly emails = new Map<string, string>();
  readonly retired = new Set<string>();

  private keyTaken(name: string, exceptUser?: string): boolean {
    const key = avatarNameKey(name);
    if (this.retired.has(key)) return true;
    return [...this.rows.values()].some(
      (row) => row.userId !== exceptUser && avatarNameKey(row.name) === key,
    );
  }

  find(userId: string): Promise<AvatarRecord | null> {
    return Promise.resolve(this.rows.get(userId) ?? null);
  }

  insert(userId: string, region: AvatarRegion, name: string): Promise<AvatarRecord | "name_taken"> {
    const existing = this.rows.get(userId);
    if (existing !== undefined) return Promise.resolve(existing);
    if (this.keyTaken(name)) return Promise.resolve("name_taken");
    const row: MemoryRow = {
      userId,
      region,
      name,
      phone: null,
      phoneRef: null,
      poBox: null,
      poBoxRef: null,
      contactsProvider: null,
      regenWindowStartedAt: null,
      regenCount: 0,
    };
    this.rows.set(userId, row);
    return Promise.resolve(row);
  }

  rename(
    userId: string,
    name: string,
    expected: RegenWindow,
    next: RegenWindow,
  ): Promise<"renamed" | "name_taken" | "stale"> {
    const row = this.rows.get(userId);
    if (
      row === undefined ||
      row.regenCount !== expected.count ||
      row.regenWindowStartedAt?.getTime() !== expected.startedAt?.getTime()
    ) {
      return Promise.resolve("stale");
    }
    if (this.keyTaken(name, userId)) return Promise.resolve("name_taken");
    this.retired.add(avatarNameKey(row.name));
    this.rows.set(userId, {
      ...row,
      name,
      regenWindowStartedAt: next.startedAt,
      regenCount: next.count,
    });
    return Promise.resolve("renamed");
  }

  setContacts(userId: string, contacts: IssuedContacts): Promise<void> {
    const row = this.rows.get(userId);
    if (row === undefined) return Promise.resolve();
    if (row.contactsProvider !== null && row.contactsProvider !== contacts.provider) {
      return Promise.resolve();
    }
    this.rows.set(userId, {
      ...row,
      phone: row.phone ?? contacts.phone?.value ?? null,
      phoneRef: row.phoneRef ?? contacts.phone?.providerRef ?? null,
      poBox: row.poBox ?? contacts.poBox?.value ?? null,
      poBoxRef: row.poBoxRef ?? contacts.poBox?.providerRef ?? null,
      contactsProvider: row.contactsProvider ?? contacts.provider,
    });
    return Promise.resolve();
  }

  emailOf(userId: string): Promise<string | null> {
    return Promise.resolve(this.emails.get(userId) ?? null);
  }
}
