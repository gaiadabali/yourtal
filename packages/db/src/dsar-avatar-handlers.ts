import type pg from "pg";
import type { DomainHandler } from "@yourtal/consent/dsar-orchestrator";

/** One issued contact handle, as the provider that issued it knows it. */
export interface AvatarContactToRelease {
  readonly kind: "phone" | "po_box";
  readonly provider: string;
  readonly providerRef: string;
}

/** Releases a handle at its provider. Rejects when it could not; the deletion is then retried. */
export type AvatarContactReleaser = (contact: AvatarContactToRelease) => Promise<void>;

interface AvatarRow {
  readonly phone_ref: string | null;
  readonly po_box_ref: string | null;
  readonly contacts_provider: string | null;
}

/** The handles a row holds, phone first. */
export function contactsOf(row: AvatarRow): AvatarContactToRelease[] {
  const provider = row.contacts_provider;
  if (provider === null) return [];
  const contacts: AvatarContactToRelease[] = [];
  if (row.phone_ref !== null)
    contacts.push({ kind: "phone", provider, providerRef: row.phone_ref });
  if (row.po_box_ref !== null) {
    contacts.push({ kind: "po_box", provider, providerRef: row.po_box_ref });
  }
  return contacts;
}

/**
 * The `avatar` DSAR domain: the avatar leaves with the account. Its phone number and P.O. Box are
 * released at the provider first, then the row is deleted, which frees the name. A release that
 * fails throws, so the row (and the provider's references) stays for the retry. Without a releaser
 * a row that holds contacts cannot be erased: deleting it would orphan them at the provider.
 * Idempotent: a second run finds no row.
 */
export function eraseAvatar(pool: pg.Pool, release?: AvatarContactReleaser): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const found = await pool.query<AvatarRow>(
      `SELECT phone_ref, po_box_ref, contacts_provider FROM identity.avatar WHERE user_id = $1`,
      [subjectId],
    );
    const row = found.rows[0];
    if (row === undefined) return 0;
    const contacts = contactsOf(row);
    if (contacts.length > 0 && release === undefined) {
      throw new Error("avatar: contacts were issued but no provider is configured to release them");
    }
    for (const contact of contacts) await release?.(contact);
    const deleted = await pool.query(`DELETE FROM identity.avatar WHERE user_id = $1`, [subjectId]);
    return contacts.length + (deleted.rowCount ?? 0);
  };
}
