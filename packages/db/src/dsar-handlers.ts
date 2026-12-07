import type pg from "pg";
import type { EventReceiver } from "@yourtal/contracts/oidc/event-receivers";
import type { DomainHandler, HandlerRegistry } from "@yourtal/consent/dsar-orchestrator";
import { meHandlers } from "./dsar-me-handlers";
import { type ProcessorCustomerDeleter, paymentHandlers } from "./dsar-payment-handlers";
import { eraseSpambank } from "./dsar-spambank-handlers";
import { type AvatarContactReleaser, eraseAvatar } from "./dsar-avatar-handlers";

/**
 * The deletion handlers for domains this database actually holds. YT-0036.
 *
 * `@yourtal/consent` owns the map of what must happen to each domain and
 * refuses to report a request complete while any is unhandled. This supplies
 * the handlers for the two domains whose data lives in Postgres today, so
 * that refusal shrinks by two rather than staying a permanent abstraction.
 *
 * ## Anonymise, not erase — and the reason is the merchant, not the schema
 *
 * `voucher.vouchers` is `anonymise` in the domain map because **a merchant
 * is owed settlement for a redemption that actually happened.** Deleting the
 * row would delete the evidence of a debt the platform still owes someone
 * who is not the subject. The event has to survive; the person attached to
 * it does not.
 *
 * So the subject is severed from the row — `owner_id` becomes a tombstone —
 * and everything the voucher needs to remain honourable and settleable is
 * left exactly as it was. A test asserts that face value, merchant and code
 * are untouched, because an "anonymisation" that quietly damaged the
 * instrument would be a deletion wearing a different name.
 */

/**
 * The value written over a subject's identifier.
 *
 * The NIL UUID, because `owner_id` is a uuid column — a readable string like
 * "erased_subject" does not fit, and discovering that at runtime is how a
 * deletion handler fails halfway through a request.
 *
 * Nil rather than NULL: a NULL owner reads as "we never knew", and the truth
 * is "we knew and were asked to forget" — a distinction a regulator and an
 * engineer both need. Nil rather than a fresh uuid per subject, because a
 * unique tombstone would still let rows be correlated back into one person,
 * which is re-identification with extra steps.
 */
export const TOMBSTONE = "00000000-0000-0000-0000-000000000000";

/**
 * Severs the subject from their vouchers, leaving each voucher honourable.
 *
 * ## It calls a function rather than running an UPDATE, and that is the control
 *
 * YT-0142 narrowed `yourtal_app` to SELECT on `voucher.vouchers`. The
 * obvious repair was `GRANT UPDATE (owner_id)`, which reads as precise —
 * the app could change who holds a voucher and not what it is worth.
 *
 * It does not express that property. A column grant permits any value in
 * the column, and `SET owner_id = <tombstone>` and `SET owner_id =
 * <attacker>` are the same statement with a different parameter. A voucher
 * is a BEARER instrument: the holder is not an attribute of the value, the
 * holder is who gets the money. So that grant would hand anyone with the
 * application credential the entire voucher float, while every value column
 * stayed reassuringly untouched.
 *
 * `voucher.anonymise_owner` is SECURITY DEFINER with the destination baked
 * into its body. The app may call it and cannot choose where the voucher
 * lands, which is exactly the authority anonymisation needs and nothing
 * more. Running erasure as the database owner was rejected for the opposite
 * reason: this is a user-triggered request handler, not an administrative
 * batch, and giving that path the owner's credential is risk 45 in
 * miniature.
 */
export function anonymiseVouchers(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const { rows } = await pool.query<{ severed: number }>(
      `SELECT voucher.anonymise_owner($1) AS severed`,
      [subjectId],
    );
    // 13.22: an auction keeps its amounts (the charity's record) but loses
    // the person, the same tombstone the voucher function uses.
    let auctions = 0;
    for (const statement of AUCTION_ANONYMISE) {
      auctions += (await pool.query(statement, [subjectId, TOMBSTONE])).rowCount ?? 0;
    }
    return (rows[0]?.severed ?? 0) + auctions;
  };
}

const AUCTION_ANONYMISE = [
  `UPDATE auction.auction SET seller_id = $2 WHERE seller_id = $1`,
  `UPDATE auction.bid SET bidder_id = $2 WHERE bidder_id = $1`,
  `UPDATE auction.settlement SET winner_id = $2 WHERE winner_id = $1`,
  `UPDATE auction.settlement SET voucher_owner_id = $2 WHERE voucher_owner_id = $1`,
  `UPDATE auction.receipt SET recipient_id = $2 WHERE recipient_id = $1`,
];

/**
 * Removes the subject from every business roster.
 *
 * `erase` rather than `anonymise`: a membership row is a statement about a
 * person and nothing else. Unlike a voucher it records no obligation to a
 * third party, so there is nothing left worth keeping once the person is
 * removed — an anonymised membership would be a row saying "somebody was an
 * analyst here", which is data with no subject and no purpose.
 */
export function eraseBusinessMemberships(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const result = await pool.query(`DELETE FROM business.business_members WHERE user_id = $1`, [
      subjectId,
    ]);
    return result.rowCount ?? 0;
  };
}

/** The `identity.user_profile` row 1.4.a created — display name, date of
 * birth, timezone and the rest of a person's own account record. */
export function eraseUserProfile(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const result = await pool.query(`DELETE FROM identity.user_profile WHERE user_id = $1`, [
      subjectId,
    ]);
    return result.rowCount ?? 0;
  };
}

/**
 * Every credential row this subject has, any `kind`. Needed its own
 * migration first (20260925200100): the original grant
 * (20260921180000) was SELECT, INSERT, UPDATE only, because until this
 * ticket nothing ever deleted a credential row.
 */
export function eraseCredentials(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const result = await pool.query(`DELETE FROM identity.credential WHERE user_id = $1`, [
      subjectId,
    ]);
    return result.rowCount ?? 0;
  };
}

/** Every session this subject holds, active or not — a DSAR erasure is a
 * stronger act than `revokeAllForUser` and removes the row entirely rather
 * than setting `revoked_at`. */
export function eraseSessions(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const result = await pool.query(`DELETE FROM identity.session WHERE user_id = $1`, [subjectId]);
    return result.rowCount ?? 0;
  };
}

/**
 * 12.4.b (#4): the teen's own guardian consent row — one per account, at
 * most. `identity.guardian_consent`'s own migration named this gap
 * ("a later ticket's to extend, not this one's to pre-empt with a grant
 * nothing here yet uses"); this is that ticket, and the retention migration
 * alongside it grants the DELETE this needs. `erase`, not `anonymise`: this
 * row records only the subject's OWN consent history, the same reasoning
 * `eraseBusinessMemberships`'s own header gives for membership rows — no
 * obligation to a third party survives here the way a voucher's does.
 */
export function eraseGuardianConsent(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const result = await pool.query(`DELETE FROM identity.guardian_consent WHERE user_id = $1`, [
      subjectId,
    ]);
    return result.rowCount ?? 0;
  };
}

/**
 * F116: the viewer's declared "my area" (`me.viewer_area`), a postcode they
 * picked by suburb. `erase`: it is the subject's own declaration and records
 * no obligation to anyone else. The table has no FK for the same reason the
 * identity tables do, so it can go in any order with them.
 */
export function eraseViewerArea(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const result = await pool.query(`DELETE FROM me.viewer_area WHERE user_id = $1`, [subjectId]);
    return result.rowCount ?? 0;
  };
}

/**
 * 1.24.a: team invitations still waiting for the subject's email address.
 *
 * An invitation is keyed by the address it was sent to, and the address lives
 * only in `identity.credential.identifier` of the password credential (other
 * kinds, such as totp or passkey, hold a user id or a WebAuthn handle there).
 * Once `eraseCredentials` has run, nothing can say whose address it was, so
 * this has to run BEFORE it, inside the same domain; `org_memberships` (a
 * later domain) can no longer find it.
 * `eraseIdentity` runs this first and the rest after it.
 *
 * Pending means not accepted: open, revoked or expired rows all still hold the
 * address. An accepted one became a membership and is deleted by
 * `org_memberships` through `accepted_by_user_id`. The app already holds
 * DELETE on the table. Match is case-insensitive, as the open-invitation index is.
 */
export function eraseInvitationsToSubject(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const result = await pool.query(
      `DELETE FROM business.team_invitations
        WHERE accepted_at IS NULL
          AND lower(email) IN (SELECT lower(identifier) FROM identity.credential
                             WHERE user_id = $1 AND kind = 'password')`,
      [subjectId],
    );
    return result.rowCount ?? 0;
  };
}

/**
 * god/TASKS.md 9.1: the person's current GOD Group Privacy Notice decision,
 * through `identity.forget_god_group_status` (SECURITY DEFINER; the app has
 * no write grant on that table). Losing the status row takes them out of
 * GOD's view; the decisions themselves stay, under `consent_records`' retain rule.
 */
export function forgetGodGroupStatus(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const { rows } = await pool.query<{ forgotten: number }>(
      "SELECT identity.forget_god_group_status($1) AS forgotten",
      [subjectId],
    );
    return rows[0]?.forgotten ?? 0;
  };
}

/**
 * The `identity` domain's full erasure, 1.4.f: business membership plus the
 * three tables above. All four are `erase`, not `anonymise`, for the same
 * reason membership already was: none of them records an obligation to
 * anyone but the subject. There is no FK between them (every
 * `identity.*`/`business.*` table's own header explains why `user_id` is a
 * free-text opaque UUID, never a foreign key), so the four deletes can run
 * in any order without a constraint violation.
 *
 * One handler, not four registry entries: `HandlerRegistry` is one function
 * per `DATA_DOMAINS` id, and `dsar.ts` names a single "identity" domain for
 * all of this, not one per table.
 */
export function eraseIdentity(pool: pg.Pool): DomainHandler {
  const memberships = eraseBusinessMemberships(pool);
  const profile = eraseUserProfile(pool);
  const credentials = eraseCredentials(pool);
  const sessions = eraseSessions(pool);
  // 12.4.b (#4): a fifth table, same treatment. Not every subject has one
  // (only ever created for a teen account, `AuthService.register`), but
  // `DELETE ... WHERE user_id = $1` against a row that never existed is
  // just `rowCount: 0` — no branch needed for "this subject was an adult".
  const guardianConsent = eraseGuardianConsent(pool);
  // F116: the declared area is account data the viewer entered themselves, so
  // it goes with the account.
  const viewerArea = eraseViewerArea(pool);
  const invitations = eraseInvitationsToSubject(pool);
  const godStatus = forgetGodGroupStatus(pool);
  return async (subjectId: string): Promise<number> => {
    // 1.24.a: first, while the credential still holds the address.
    const invited = await invitations(subjectId);
    const counts = await Promise.all([
      memberships(subjectId),
      profile(subjectId),
      credentials(subjectId),
      sessions(subjectId),
      guardianConsent(subjectId),
      viewerArea(subjectId),
      godStatus(subjectId),
    ]);
    return counts.reduce((total, n) => total + n, invited);
  };
}

/**
 * The `partner_links` domain (14.3): revokes the subject's partner links,
 * detaches them from the receipts they reported and deletes their link
 * codes, all inside `platform.forget_partner_subject` (SECURITY DEFINER, like
 * `voucher.anonymise_owner`), so the app needs no wider grant for it.
 * `anonymise`: the receipt rows must survive, or a receipt could earn twice.
 */
export function forgetPartnerLinks(pool: pg.Pool): DomainHandler {
  return async (subjectId: string): Promise<number> => {
    const { rows } = await pool.query<{ forgotten: number }>(
      "SELECT platform.forget_partner_subject($1) AS forgotten",
      [subjectId],
    );
    return rows[0]?.forgotten ?? 0;
  };
}

/**
 * `oidc.forget_subject` refuses an empty receiver list, so that a list lost to a bug
 * cannot silently drop every app link. An environment with no receiver on purpose
 * (production, until its first sign-in client) passes this instead: it matches no
 * sector, so the function writes no event and still deletes the person's `oidc.*`
 * rows and ends the access of any teen they invited. It runs only for a person with
 * no `oidc.subject` row, so a list that is empty by mistake (a mistyped environment)
 * fails the domain instead of dropping an app link nobody was told about.
 */
const NO_RECEIVER = [{ sector: "-", clientId: "-" }];

/**
 * The `connected_apps` domain (docs/29 §5): `oidc.forget_subject` queues one
 * `account-deleted` event per app the person signed in to, in the same statement that
 * erases their `oidc.*` rows. `erase`: the events carry only the app's own `sub`.
 * The worker delivers them (Y4), and its sweep calls this handler again for any
 * person whose deletion failed here.
 */
export function forgetConnectedApps(
  pool: pg.Pool,
  receivers: readonly EventReceiver[],
): DomainHandler {
  const none = receivers.length === 0;
  const list = JSON.stringify(none ? NO_RECEIVER : receivers);
  const guard = none ? "WHERE NOT EXISTS (SELECT 1 FROM oidc.subject WHERE user_id = $1)" : "";
  return async (subjectId: string): Promise<number> => {
    const { rows } = await pool.query<{ forgotten: number }>(
      `SELECT oidc.forget_subject($1, $2::jsonb) AS forgotten ${guard}`,
      [subjectId, list],
    );
    if (rows[0] === undefined) {
      throw new Error("connected_apps: the person has app links but no receiver is configured");
    }
    return rows[0].forgotten;
  };
}

/**
 * The handlers this database can supply today.
 *
 * Deliberately NOT a complete registry. Passing it to `executeDeletion` still
 * produces an incomplete report, naming every domain that owes a handler —
 * which is the honest state and the thing that should stay visible until
 * each service ships its own.
 *
 * Every handler runs as the APPLICATION. The voucher domain reaches the
 * value path through `voucher.anonymise_owner` rather than through a wider
 * grant — see the note on `anonymiseVouchers`.
 */
export function postgresHandlers(
  pool: pg.Pool,
  options: {
    readonly deleteAtProcessor?: ProcessorCustomerDeleter;
    /** The environment's receivers; `[]` is production's. Without it the domain stays unhandled. */
    readonly receivers?: readonly EventReceiver[];
    /** Releases an avatar's phone or P.O. Box at its provider; without it a row holding one fails. */
    readonly releaseAvatarContact?: AvatarContactReleaser;
  } = {},
): HandlerRegistry {
  return {
    vouchers: anonymiseVouchers(pool),
    // 1.4.f: business membership plus identity.user_profile, .credential
    // and .session — see eraseIdentity's own doc comment.
    identity: eraseIdentity(pool),
    partner_links: forgetPartnerLinks(pool),
    // 3.7 Y2: a deletion tells the apps. Unhandled until the caller names its receivers.
    ...(options.receivers === undefined
      ? {}
      : { connected_apps: forgetConnectedApps(pool, options.receivers) }),
    // Spambank (BUILD.md 4.11): the mailbox row goes `erasing` and its name is retired; the worker
    // destroys the mail account.
    spambank: eraseSpambank(pool),
    // The avatar: contacts released at their provider, then the row goes and its name is retired.
    avatar: eraseAvatar(pool, options.releaseAvatarContact),
    // 1.20: me.*, account-security tokens, org memberships and watch sessions.
    ...meHandlers(pool),
    // 5.1.d, 5.1.h: a bidder's saved card, here and at the processor. Without a deleter the
    // domain stays unhandled: erasing the rows alone would orphan the processor's customer.
    ...paymentHandlers(pool, options.deleteAtProcessor),
  };
}
