import { Logger } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { createSimulatedPush } from "@yourtal/drivers/push";

export type NoticeCategory =
  | "competition_won"
  | "claim_sent"
  | "tender_offer_received"
  | "tender_offer_won"
  | "tender_offer_lost"
  | "tender_awarded"
  | "tender_expired";

export type NoticeLocale = "en-AU" | "id-ID";
type Locale = NoticeLocale;
type Copy = (args: Readonly<Record<string, string>>) => readonly [string, string];

/** Both locales, written natively (id-ID strings are listed in ID-STRINGS-TO-CHECK.md). */
const COPY: Record<Locale, Record<NoticeCategory, Copy>> = {
  "en-AU": {
    competition_won: (a) => [
      `${a["avatar"] ?? ""} won a competition`,
      `Your avatar won ${a["prize"] ?? ""}. It's in your wallet's prizes.`,
    ],
    claim_sent: (a) => [
      `${a["item"] ?? ""} from ${a["business"] ?? ""} was sent`,
      a["method"] === "email"
        ? "It was sent to your avatar's email. Open your wallet to confirm it arrived."
        : "Open your wallet to confirm it arrived.",
    ],
    tender_offer_received: (a) => [
      "New offer on your tender",
      `${a["business"] ?? ""} made an offer for ${a["title"] ?? ""}.`,
    ],
    tender_offer_won: (a) => [
      "Your offer was accepted",
      `A member accepted your offer for ${a["title"] ?? ""}.`,
    ],
    tender_offer_lost: (a) => [
      "Another offer was chosen",
      `The member chose another offer for ${a["title"] ?? ""}.`,
    ],
    tender_awarded: (a) => [
      "Your voucher is ready",
      `${a["title"] ?? ""} from ${a["business"] ?? ""} is in your wallet.`,
    ],
    tender_expired: (a) => [
      "Your tender has closed",
      `${a["title"] ?? ""} closed without an accepted offer.`,
    ],
  },
  "id-ID": {
    competition_won: (a) => [
      `${a["avatar"] ?? ""} menang kompetisi`,
      `Avatarmu memenangkan ${a["prize"] ?? ""}. Hadiahnya sudah ada di dompetmu.`,
    ],
    claim_sent: (a) => [
      `${a["item"] ?? ""} dari ${a["business"] ?? ""} sudah dikirim`,
      a["method"] === "email"
        ? "Dikirim ke email avatarmu. Buka dompetmu untuk memastikan sudah sampai."
        : "Buka dompetmu untuk memastikan sudah sampai.",
    ],
    tender_offer_received: (a) => [
      "Ada penawaran baru untuk tendermu",
      `${a["business"] ?? ""} mengajukan penawaran untuk ${a["title"] ?? ""}.`,
    ],
    tender_offer_won: (a) => [
      "Penawaranmu diterima",
      `Seorang anggota menerima penawaranmu untuk ${a["title"] ?? ""}.`,
    ],
    tender_offer_lost: (a) => [
      "Penawaran lain yang dipilih",
      `Anggota memilih penawaran lain untuk ${a["title"] ?? ""}.`,
    ],
    tender_awarded: (a) => [
      "Vouchermu sudah siap",
      `${a["title"] ?? ""} dari ${a["business"] ?? ""} sudah ada di dompetmu.`,
    ],
    tender_expired: (a) => [
      "Tendermu sudah ditutup",
      `${a["title"] ?? ""} ditutup tanpa penawaran yang diterima.`,
    ],
  },
};

const logger = new Logger("MemberNotice");
const push = createSimulatedPush();

/** What was written (or already there), so a caller can mail the same words to the avatar. */
export interface MemberNotice {
  readonly title: string;
  readonly body: string;
  readonly locale: NoticeLocale;
  readonly region: "AU" | "ID";
  /** False when this `dedupeKey` had a notice already: a replay, nothing new was written. */
  readonly created: boolean;
}

/**
 * An in-app notice (`me.notification`), once per `dedupeKey`, plus a simulated push where the
 * person allows it. Best effort: the thing being announced has already happened. Answers the
 * notice text (null when the member has no profile or the write failed).
 */
export async function notifyMember(
  db: Pool | PoolClient,
  input: {
    userId: string;
    category: NoticeCategory;
    dedupeKey: string;
    args: Readonly<Record<string, string>>;
    metadata?: Record<string, unknown>;
  },
): Promise<MemberNotice | null> {
  try {
    const { rows } = await db.query<{ region: "AU" | "ID"; display_locale: Locale }>(
      `SELECT region, display_locale FROM identity.user_profile WHERE user_id = $1`,
      [input.userId],
    );
    const person = rows[0];
    if (person === undefined) return null;
    const [title, body] = COPY[person.display_locale][input.category](input.args);
    const inserted = await db.query(
      `INSERT INTO me.notification (user_id, region, category, title, body, metadata)
       SELECT $1, $2, $3, $4, $5, $6::jsonb
        WHERE NOT EXISTS (SELECT 1 FROM me.notification
                           WHERE user_id = $1 AND category = $3 AND metadata->>'dedupeKey' = $7)`,
      [
        input.userId,
        person.region,
        input.category,
        title,
        body,
        JSON.stringify({ ...input.metadata, dedupeKey: input.dedupeKey }),
        input.dedupeKey,
      ],
    );
    const notice = {
      title,
      body,
      locale: person.display_locale,
      region: person.region,
      created: inserted.rowCount !== 0,
    };
    if (!notice.created) return notice;
    const pref = await db.query<{ push_enabled: boolean }>(
      `SELECT push_enabled FROM me.notification_preference WHERE user_id = $1 AND category = $2`,
      [input.userId, input.category],
    );
    if (pref.rows[0]?.push_enabled === false) return notice;
    const sent = await push.send({
      idempotencyKey: `${input.category}:${input.dedupeKey}`,
      to: input.userId,
      region: person.region,
      category: input.category,
      title,
      body,
    });
    if (sent.isErr()) logger.warn(`${input.category} push not sent: ${sent.error.kind}`);
    return notice;
  } catch (error) {
    logger.warn(`${input.category} notice failed: ${String(error)}`);
    return null;
  }
}

/** The people on a business's team who should hear about a tender (owners and admins). */
export async function teamOf(db: Pool | PoolClient, businessId: string): Promise<string[]> {
  const { rows } = await db.query<{ user_id: string }>(
    `SELECT user_id FROM business.business_members
      WHERE business_id = $1 AND role IN ('owner', 'admin', 'merchandiser') LIMIT 20`,
    [businessId],
  );
  return rows.map((r) => r.user_id);
}
