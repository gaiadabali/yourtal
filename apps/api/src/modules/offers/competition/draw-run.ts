import type { PoolClient } from "pg";
import { DRAW_ALGORITHM } from "@yourtal/contracts/competition/competition";
import { entriesDigestOf, winnerIndexOf } from "@yourtal/contracts/competition/draw";
import type { CompetitionRow, CompetitionStore, EntryRow } from "./competition.store";
import { retireEntryHoldings } from "./prize-issuer";

/**
 * The draw itself, shared by a business's draw and GOD's staff draw: reveal the seed committed
 * at creation, digest the entries in draw order, pick the index, record it with an audit row and
 * spend every entry holding. The caller holds the row lock and has checked state and footing.
 * Anyone with the entry ids can recompute the winner from what this records.
 */
export async function runDraw(
  store: CompetitionStore,
  tx: PoolClient,
  row: CompetitionRow,
  actor: { readonly kind: "business_user" | "staff"; readonly ref: string },
  extraDetail: Record<string, unknown> = {},
): Promise<EntryRow | null> {
  const seed = await store.seedOf(tx, row.id);
  const entries = await store.entriesInDrawOrder(tx, row.id);
  const digest = entriesDigestOf(entries.map((e) => e.id));
  const index = winnerIndexOf(seed, row.id, digest, entries.length);
  const winner = index === null ? null : (entries[index] ?? null);
  await store.insertDraw(tx, {
    competitionId: row.id,
    region: row.region,
    drawnBy: actor.ref,
    algorithm: DRAW_ALGORITHM,
    seed,
    entriesDigest: digest,
    entryCount: entries.length,
    winnerIndex: index,
    winnerEntryId: winner?.id ?? null,
  });
  await store.audit(tx, {
    competitionId: row.id,
    region: row.region,
    action: "drawn",
    actorKind: actor.kind,
    actorRef: actor.ref,
    detail: {
      seed,
      entriesDigest: digest,
      entryCount: entries.length,
      winnerIndex: index,
      winnerEntryId: winner?.id ?? null,
      ...extraDetail,
    },
  });
  await retireEntryHoldings(tx, row.id);
  return winner;
}
