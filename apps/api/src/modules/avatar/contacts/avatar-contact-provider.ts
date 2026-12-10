/**
 * Where an avatar's phone number and P.O. Box come from, and how a text or a piece of post reaches
 * the avatar. Vendor-neutral: a phone vendor and a P.O. Box (mail forwarding) vendor plug in behind
 * this once they are contracted, without the avatar code changing. `AVATAR_CONTACTS_DRIVER` picks
 * the implementation.
 *
 * Going from the simulated provider to a real vendor (build plan 2.3, "Avatar phone and P.O. Box"
 * and "Texts and post to the avatar"). None of this is a config change alone:
 *   1. Contract a virtual-number vendor and a P.O. Box or mail-handling vendor, and settle who pays
 *      (OD-10).
 *   2. Write a provider class for the vendor here, with `simulated: false` and its own `id`, and add
 *      that id to AVATAR_CONTACTS_DRIVERS (a new enum value). Do NOT reuse "simulated" and do not
 *      add a second simulated id: `REAL_CONTACT_PROVIDER_IDS` (avatar.service.ts) fails closed, so
 *      a made-up id reads as demo, and the vendor id must be listed there on purpose in the same
 *      change. Rule 6 (a business never sees a demo contact) rests on that list.
 *   3. Put the vendor credentials in `/opt/yourtal/secrets/app.env`, never in the repo.
 *   4. Add a signed inbound route for the vendor to call (text received, post scanned). It checks
 *      the vendor's signature, finds the avatar by the number or box, and writes an inbox item with
 *      `AvatarInboxService.create` (source `vendor`, `simulated: false`, a `dedupeKey` from the
 *      vendor's message id). `receiveInbound` below is then not used for that vendor: the vendor
 *      pushes, and this provider only has to answer `unsupported` to the staff demo tool.
 *   5. Promote the provider to a registry boundary in `packages/drivers`, so the N-2 boot guards
 *      apply, and keep `simulated` refused in production (app-config.ts).
 *   6. Switch `AVATAR_CONTACTS_DRIVER` to the vendor id and keep `AVATAR_INBOX` on.
 * The staff tool (`POST /api/staff/avatar-inbox/simulate`) only works while the provider is
 * simulated; with a real vendor it answers 409.
 */
export type AvatarRegion = "AU" | "ID";

export interface AvatarContactRequest {
  readonly userId: string;
  readonly region: AvatarRegion;
  /** The avatar's name: a P.O. Box is held in it, never in the member's own name. */
  readonly avatarName: string;
}

/** One issued handle: what the member and businesses see, and the provider's own reference. */
export interface IssuedContact {
  readonly value: string;
  readonly providerRef: string;
}

/** One text or piece of post arriving for an avatar. */
export interface InboundMessageRequest {
  readonly userId: string;
  readonly region: AvatarRegion;
  readonly channel: "text" | "post";
  /** What the member sees as the sender. */
  readonly senderLabel: string;
  readonly subject: string;
  readonly body: string;
}

/** An inbox item ready to be written: the provider says whether it is a demo one. */
export interface InboundDraft {
  readonly channel: "text" | "post";
  readonly senderLabel: string;
  readonly subject: string;
  readonly body: string;
  readonly simulated: boolean;
}

/** `unsupported`: this provider cannot take inbound messages (none contracted). */
export type InboundResult =
  | { readonly ok: true; readonly draft: InboundDraft }
  | { readonly ok: false; readonly reason: "unsupported" };

/** `unsupported` means this provider cannot issue that kind in that region: the slot stays empty. */
export type ContactIssue =
  | { readonly ok: true; readonly contact: IssuedContact }
  | { readonly ok: false; readonly reason: "unsupported" | "unavailable" };

export interface AvatarContactProvider {
  /** Stored with the contacts, so a release goes back to the provider that issued them. */
  readonly id: string;
  /** Demo values that reach nobody: shown as such, and never passed to a business. */
  readonly simulated: boolean;
  issuePhone(request: AvatarContactRequest): Promise<ContactIssue>;
  issuePoBox(request: AvatarContactRequest): Promise<ContactIssue>;
  /**
   * The inbound seam: turns a text or piece of post for an avatar into an inbox item to write. The
   * simulated provider answers a draft with `simulated: true` (nothing was dialled or posted); `off`
   * answers `unsupported`. It never reveals the avatar's number or box.
   */
  receiveInbound(request: InboundMessageRequest): Promise<InboundResult>;
  /** Gives a handle back. Resolves when it is released (or was never known); rejects to retry. */
  release(contact: {
    readonly kind: "phone" | "po_box";
    readonly providerRef: string;
  }): Promise<void>;
}

export const AVATAR_CONTACT_PROVIDER = Symbol("AVATAR_CONTACT_PROVIDER");

export const AVATAR_CONTACTS_DRIVERS = ["off", "simulated"] as const;
export type AvatarContactsDriver = (typeof AVATAR_CONTACTS_DRIVERS)[number];

/** No provider contracted: every slot stays empty and nothing is ever issued. */
export const OFF_PROVIDER: AvatarContactProvider = {
  id: "off",
  simulated: false,
  issuePhone: () => Promise.resolve({ ok: false, reason: "unsupported" }),
  issuePoBox: () => Promise.resolve({ ok: false, reason: "unsupported" }),
  receiveInbound: () => Promise.resolve({ ok: false, reason: "unsupported" }),
  // Nothing it could have issued, so nothing to give back.
  release: () => Promise.resolve(),
};
