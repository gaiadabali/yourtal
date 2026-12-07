import type { SpambankAccountClient } from "@yourtal/drivers/spambank";
import type { Pool } from "pg";
import type { SpambankDriver } from "@yourtal/drivers/spambank";
import { folderOf, mailboxFolders, parseMailboxes } from "../ingest/folders";
import type { MailboxFolders } from "../ingest/folders";
import { INGEST_EMAIL_PROPERTIES, parseEmail } from "../ingest/jmap-email";
import { JmapProblem, call, jmapAccountId, resultOf } from "../ingest/jmap-session";
import { markReleased, pendingReleases } from "./invoices.store";

/**
 * Moving a held message between the member's folders, as the member's own account (JMAP `Email/set`
 * replacing `mailboxIds`). Held = Junk; paid = Inbox; from a sender the group shut out = Spam.
 */

export type Target = "inbox" | "junk" | "spam";

export async function folders(
  client: SpambankAccountClient,
  storedJunkId: string | null,
): Promise<{ accountId: string; folders: MailboxFolders }> {
  const accountId = await jmapAccountId(client);
  const responses = await call(client, [
    ["Mailbox/get", { accountId, properties: ["role", "name"] }, "m"],
  ]);
  return {
    accountId,
    folders: mailboxFolders(parseMailboxes(resultOf(responses, "m")["list"]), storedJunkId),
  };
}

function targetId(target: Target, f: MailboxFolders): string | null {
  return target === "inbox" ? f.inboxId : target === "junk" ? f.junkId : f.spamId;
}

/** True when the message is now in `target` (or already was); false when it is gone. */
export async function moveMessage(
  client: SpambankAccountClient,
  storedJunkId: string | null,
  emailId: string,
  target: Target,
): Promise<boolean> {
  const { accountId, folders: f } = await folders(client, storedJunkId);
  const to = targetId(target, f);
  if (to === null) throw new JmapProblem("no_folder", `the ${target} folder is missing`);
  const got = await call(client, [
    ["Email/get", { accountId, ids: [emailId], properties: INGEST_EMAIL_PROPERTIES }, "e"],
  ]);
  const list = resultOf(got, "e")["list"];
  const email = parseEmail(Array.isArray(list) ? list[0] : undefined);
  if (email === null) return false;
  if (folderOf(email, f) === target) return true;
  await call(client, [
    ["Email/set", { accountId, update: { [emailId]: { mailboxIds: { [to]: true } } } }, "u"],
  ]);
  return true;
}

/**
 * The release job: every paid invoice whose message is not back in the Inbox yet. A message the member
 * deleted meanwhile counts as released (nothing to move); a mail server that is down leaves it for the
 * next run.
 */
export async function releasePaid(
  pool: Pool,
  driver: SpambankDriver,
  now: () => Date,
  log: (message: string) => void = (m) => console.error(m),
): Promise<{ released: number; failed: number }> {
  let released = 0;
  let failed = 0;
  for (const item of await pendingReleases(pool)) {
    try {
      const client = driver.account(item.mailbox.local_part, item.mailbox.domain);
      await moveMessage(client, item.mailbox.junk_mailbox_id, item.emailId, "inbox");
      await markReleased(pool, item.invoiceId, now());
      released += 1;
    } catch (error) {
      if (!(error instanceof JmapProblem)) throw error;
      failed += 1;
      log(`[spambank] reach release ${item.invoiceId}: ${error.code}; retried next run`);
    }
  }
  return { released, failed };
}
