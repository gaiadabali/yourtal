import { createHash, randomUUID } from "node:crypto";
import { OFF_PROVIDER } from "./avatar-contact-provider";
import type {
  AvatarContactProvider,
  AvatarContactRequest,
  AvatarContactsDriver,
  ContactIssue,
  InboundMessageRequest,
  InboundResult,
} from "./avatar-contact-provider";

/**
 * The simulated contact provider: demo values that reach nobody, kept in memory, and never dialled
 * or posted to. Phone numbers come from the mobile numbers ACMA lists for use in fiction, so a demo
 * number shown on screen is not a stranger's. Indonesia has no such list, so no demo phone is
 * issued there. A P.O. Box is marked "(demo)" in its own text.
 */
export const FICTION_MOBILES: readonly string[] = [
  "+61491570006",
  "+61491570156",
  "+61491570157",
  "+61491570158",
  "+61491570159",
  "+61491570110",
  "+61491570313",
  "+61491570737",
  "+61491571266",
  "+61491571491",
  "+61491571804",
  "+61491572549",
  "+61491572665",
  "+61491572983",
];

/** A stable number in 0..range-1 for a member, so a demo stays the same across restarts. */
function slot(userId: string, salt: string, range: number): number {
  const digest = createHash("sha256").update(`${salt}:${userId}`).digest();
  return digest.readUInt32BE(0) % range;
}

export function createSimulatedAvatarContacts(): AvatarContactProvider & {
  readonly issued: ReadonlyMap<string, string>;
} {
  const issued = new Map<string, string>();

  function hold(value: string): ContactIssue {
    const providerRef = `sim-${randomUUID()}`;
    issued.set(providerRef, value);
    return { ok: true, contact: { value, providerRef } };
  }

  return {
    id: "simulated",
    simulated: true,
    issued,
    issuePhone(request: AvatarContactRequest): Promise<ContactIssue> {
      if (request.region !== "AU") return Promise.resolve({ ok: false, reason: "unsupported" });
      const number = FICTION_MOBILES[slot(request.userId, "phone", FICTION_MOBILES.length)];
      if (number === undefined) return Promise.resolve({ ok: false, reason: "unavailable" });
      return Promise.resolve(hold(number));
    },
    issuePoBox(request: AvatarContactRequest): Promise<ContactIssue> {
      const box = 1000 + slot(request.userId, "po_box", 9000);
      const value =
        request.region === "AU"
          ? `PO Box ${String(box)} (demo), Sydney NSW 2001`
          : `Kotak Pos ${String(box)} (demo), Jakarta 10000`;
      return Promise.resolve(hold(value));
    },
    receiveInbound(request: InboundMessageRequest): Promise<InboundResult> {
      // Nothing is dialled or posted: the draft is the whole delivery, and it is marked as demo.
      return Promise.resolve({
        ok: true,
        draft: {
          channel: request.channel,
          senderLabel: request.senderLabel,
          subject: request.subject,
          body: request.body,
          simulated: true,
        },
      });
    },
    release(contact): Promise<void> {
      // Unknown refs (issued before a restart) are already gone from memory: nothing to release.
      issued.delete(contact.providerRef);
      return Promise.resolve();
    },
  };
}

/**
 * Owner decision 2026-12-07 (docs/16 AA8): every avatar has one phone and one P.O. Box, both
 * simulated until a vendor is contracted, so the simulation is the default outside production.
 * Production never hands members demo contacts: unset there means off.
 */
export function resolveAvatarContactsDriver(env: {
  readonly AVATAR_CONTACTS_DRIVER?: string | undefined;
  readonly APP_ENV?: string | undefined;
}): AvatarContactsDriver {
  const driver = env.AVATAR_CONTACTS_DRIVER ?? (env.APP_ENV === "production" ? "off" : "simulated");
  if (driver !== "off" && driver !== "simulated") {
    throw new Error(`AVATAR_CONTACTS_DRIVER must be off or simulated, not "${driver}".`);
  }
  if (driver === "simulated" && env.APP_ENV === "production") {
    throw new Error("AVATAR_CONTACTS_DRIVER=simulated is refused in production.");
  }
  return driver;
}

export function createAvatarContactProvider(driver: AvatarContactsDriver): AvatarContactProvider {
  return driver === "simulated" ? createSimulatedAvatarContacts() : OFF_PROVIDER;
}

/**
 * Releases go to the provider that issued the handle, even after the driver has changed. The
 * simulated provider's handles reach nobody, so releasing them is always safe; a handle from a
 * provider this server no longer knows is refused, so the deletion stays visible and is retried.
 */
export function releaserFor(current: AvatarContactProvider) {
  return async (contact: {
    readonly kind: "phone" | "po_box";
    readonly provider: string;
    readonly providerRef: string;
  }): Promise<void> => {
    if (contact.provider === current.id) return current.release(contact);
    if (contact.provider === "simulated") return;
    throw new Error(`avatar: no provider "${contact.provider}" to release a ${contact.kind}`);
  };
}
