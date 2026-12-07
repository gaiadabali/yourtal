import { createHash, createHmac } from "node:crypto";

/**
 * docs/16 AA: the competition draw, commit-reveal. A 32-byte seed is made when the competition is
 * created and only its sha256 (the commitment) is shown; the draw reveals the seed. The winner
 * index depends on the seed AND the exact ordered entry list, so neither the business (who never
 * sees the seed before the draw) nor GOD (who cannot change entries) can steer it, and anyone with
 * the published values can recompute it with `winnerIndexOf`.
 */

export const sha256Hex = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

/** The entries in draw order (entry time, then id), joined and hashed. */
export function entriesDigestOf(entryIdsInOrder: readonly string[]): string {
  return sha256Hex(entryIdsInOrder.join("\n"));
}

/**
 * HMAC-SHA256(seed, `${competitionId}:${entriesDigest}`) read as a 256-bit integer, mod n. The
 * modulo bias for n below 2^32 is under 2^-224: negligible, and stated in DRAW_ALGORITHM.
 */
export function winnerIndexOf(
  seedHex: string,
  competitionId: string,
  entriesDigest: string,
  entryCount: number,
): number | null {
  if (entryCount <= 0) return null;
  const mac = createHmac("sha256", Buffer.from(seedHex, "hex"))
    .update(`${competitionId}:${entriesDigest}`, "utf8")
    .digest("hex");
  return Number(BigInt(`0x${mac}`) % BigInt(entryCount));
}

/** Does the published seed match the commitment shown before entries opened? */
export function seedMatchesCommitment(seedHex: string, commitment: string): boolean {
  return createHash("sha256").update(Buffer.from(seedHex, "hex")).digest("hex") === commitment;
}

/** The commitment for a seed: sha256 over the seed's raw bytes. */
export function commitmentOf(seedHex: string): string {
  return createHash("sha256").update(Buffer.from(seedHex, "hex")).digest("hex");
}
