import { createHmac, randomInt } from "node:crypto";
import { CODE_ALPHABET, CODE_LENGTH, normaliseCode } from "@yourtal/contracts/participation";

export const PARTICIPATION_CODE_KEY = Symbol("PARTICIPATION_CODE_KEY");

/**
 * The key codes are looked up by: derived from the reward attestation
 * secret with its own label, so no new secret is needed and the two uses
 * cannot be swapped. A database read alone never yields a usable code.
 */
export function participationCodeKey(rewardAttestationSecret: string): Buffer {
  return createHmac("sha256", rewardAttestationSecret)
    .update("yourtal participation-code key v1")
    .digest();
}

export function hashCode(key: Buffer, code: string): string {
  return createHmac("sha256", key).update(normaliseCode(code)).digest("hex");
}

/** A fresh code from the unambiguous alphabet: about 49 bits, never guessed in practice. */
export function newCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i += 1)
    code += CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length));
  return code;
}

/** A CSV cell, quoted when it holds a comma, quote or newline, and never read as a formula. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
