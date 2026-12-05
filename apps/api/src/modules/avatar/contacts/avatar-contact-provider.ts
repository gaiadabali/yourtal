/**
 * Where an avatar's phone number and P.O. Box come from. Vendor-neutral: a phone vendor and a
 * P.O. Box (mail forwarding) vendor plug in behind this once they are contracted, without the
 * avatar code changing. `AVATAR_CONTACTS_DRIVER` picks the implementation.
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
  // Nothing it could have issued, so nothing to give back.
  release: () => Promise.resolve(),
};
