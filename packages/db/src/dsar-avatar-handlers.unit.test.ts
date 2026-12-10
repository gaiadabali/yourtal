import { describe, expect, it, vi } from "vitest";
import type pg from "pg";
import { contactsOf, eraseAvatar } from "./dsar-avatar-handlers";
import type { AvatarContactToRelease } from "./dsar-avatar-handlers";

/** A pool that answers the handler's statements from one in-memory row. */
function fakePool(row: Record<string, string | null> | undefined) {
  let current = row;
  const statements: string[] = [];
  const pool = {
    query: vi.fn((sql: string) => {
      statements.push(sql.trim().split(/\s+/)[0] ?? "");
      // The inbox and message-record erase: nothing held in this fake.
      if (sql.trim().startsWith("DELETE")) return Promise.resolve({ rows: [], rowCount: 0 });
      if (sql.trim().startsWith("SELECT")) {
        return Promise.resolve({ rows: current === undefined ? [] : [current] });
      }
      const deleted = current === undefined ? 0 : 1;
      current = undefined;
      return Promise.resolve({ rows: [{ deleted }] });
    }),
  };
  return { pool: pool as unknown as pg.Pool, statements };
}

const WITH_CONTACTS = { phone_ref: "ph-1", po_box_ref: "pb-1", contacts_provider: "simulated" };
const NAME_ONLY = { phone_ref: null, po_box_ref: null, contacts_provider: null };

describe("contactsOf", () => {
  it("lists the phone then the P.O. Box, with their provider", () => {
    expect(contactsOf(WITH_CONTACTS)).toEqual([
      { kind: "phone", provider: "simulated", providerRef: "ph-1" },
      { kind: "po_box", provider: "simulated", providerRef: "pb-1" },
    ]);
  });

  it("is empty when nothing was issued", () => {
    expect(contactsOf(NAME_ONLY)).toEqual([]);
  });
});

describe("eraseAvatar", () => {
  it("releases every contact before it deletes the row and retires the name", async () => {
    const { pool, statements } = fakePool(WITH_CONTACTS);
    const released: AvatarContactToRelease[] = [];
    const release = vi.fn((contact: AvatarContactToRelease) => {
      expect(statements).not.toContain("WITH");
      released.push(contact);
      return Promise.resolve();
    });

    await expect(eraseAvatar(pool, release)("user-1")).resolves.toBe(3);
    expect(released.map((contact) => contact.kind)).toEqual(["phone", "po_box"]);
    expect(statements).toEqual(["DELETE", "DELETE", "SELECT", "WITH"]);
  });

  it("keeps the row when a release fails, so the deletion can be retried", async () => {
    const { pool, statements } = fakePool(WITH_CONTACTS);
    const release = vi.fn(() => Promise.reject(new Error("provider down")));

    await expect(eraseAvatar(pool, release)("user-1")).rejects.toThrow("provider down");
    expect(statements).toEqual(["DELETE", "DELETE", "SELECT"]);
  });

  it("refuses to orphan contacts when no provider can release them", async () => {
    const { pool, statements } = fakePool(WITH_CONTACTS);

    await expect(eraseAvatar(pool)("user-1")).rejects.toThrow(/no provider/);
    expect(statements).toEqual(["DELETE", "DELETE", "SELECT"]);
  });

  it("deletes a name-only avatar without a provider", async () => {
    const { pool } = fakePool(NAME_ONLY);
    await expect(eraseAvatar(pool)("user-1")).resolves.toBe(1);
  });

  it("is a no-op the second time", async () => {
    const { pool } = fakePool(undefined);
    await expect(eraseAvatar(pool)("user-1")).resolves.toBe(0);
  });
});
