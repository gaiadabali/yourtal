import { Logger } from "@nestjs/common";
import type { Pool } from "pg";
import type { ClaimMethod } from "@yourtal/contracts/reward/holding-handover";
import type { AvatarService } from "../../avatar/avatar.service";
import type { AvatarInboxService } from "../../avatar/inbox/avatar-inbox.service";
import type { AvatarMailer } from "../../avatar/mail/avatar-mailer";
import { notifyMember, type NoticeLocale } from "../../offers/member-notice";

/** What the business's "mark sent" just did, as the notices need it. */
export interface ClaimSentEvent {
  readonly userId: string;
  readonly region: "AU" | "ID";
  readonly businessId: string;
  readonly holdingId: string;
  readonly itemTitle: string;
  readonly method: ClaimMethod;
  /** The P.O. Box was a demo one: nothing was posted, so the member gets a demo parcel item. */
  readonly addressIsDemo: boolean;
  readonly sentAt: Date;
}

export interface ClaimSentNoticesDeps {
  readonly pool: Pool;
  readonly avatars: Pick<AvatarService, "find">;
  readonly inbox: Pick<AvatarInboxService, "create">;
  readonly mailer: Pick<AvatarMailer, "send">;
  /** AVATAR_INBOX: the parcel item is written only while the inbox exists. */
  readonly inboxEnabled: boolean;
}

/** `Parcel from <Business>: <item>`; the body stays plain, the screen adds the demo line. */
const PARCEL: Record<NoticeLocale, (business: string, item: string) => [string, string]> = {
  "en-AU": (business, item) => [
    `Parcel from ${business}: ${item}`,
    `${item} from ${business} was sent to your avatar's P.O. Box.`,
  ],
  "id-ID": (business, item) => [
    `Paket dari ${business}: ${item}`,
    `${item} dari ${business} dikirim ke Kotak Pos avatarmu.`,
  ],
};

const logger = new Logger("ClaimSentNotices");

/**
 * WP4-T5 and T7: what the member hears when a business marks a post or email claim sent. The
 * in-app notice always; for an email claim also the mail "<Item> from <Business> was sent" to the
 * avatar's address; for a post claim to a demo P.O. Box a demo `post` inbox item (a parcel). The
 * caller runs this once, on the real requested-to-sent move, and every write is also keyed on the
 * holding, so a replay writes nothing twice. Best effort: the claim is already marked sent.
 */
export class ClaimSentNotices {
  constructor(private readonly deps: ClaimSentNoticesDeps) {}

  async notify(event: ClaimSentEvent): Promise<void> {
    try {
      const { rows } = await this.deps.pool.query<{ display_name: string }>(
        `SELECT display_name FROM business.business_accounts WHERE id = $1::uuid`,
        [event.businessId],
      );
      const business = rows[0]?.display_name ?? "";
      const stamp = String(event.sentAt.getTime());
      const notice = await notifyMember(this.deps.pool, {
        userId: event.userId,
        category: "claim_sent",
        dedupeKey: `claim-sent:${event.holdingId}:${stamp}`,
        args: { item: event.itemTitle, business, method: event.method },
        metadata: { holdingId: event.holdingId, method: event.method },
      });
      if (notice === null) return;
      if (event.method === "email" && notice.created) {
        await this.deps.mailer.send({
          userId: event.userId,
          region: event.region,
          businessName: business,
          subject: notice.title,
          body: notice.body,
          dedupeKey: `claim-sent:${event.holdingId}:${stamp}`,
        });
      }
      if (event.method === "post" && event.addressIsDemo) {
        await this.writeParcel(event, business, notice.locale);
      }
    } catch (error) {
      logger.warn(`claim-sent notices failed: ${String(error)}`);
    }
  }

  /** The member's parcel: demo (nothing was posted), once per holding. */
  private async writeParcel(
    event: ClaimSentEvent,
    business: string,
    locale: NoticeLocale,
  ): Promise<void> {
    if (!this.deps.inboxEnabled) return;
    const avatar = await this.deps.avatars.find(event.userId);
    if (avatar === null) return;
    const [subject, body] = PARCEL[locale](business, event.itemTitle);
    await this.deps.inbox.create({
      userId: event.userId,
      region: avatar.region,
      channel: "post",
      senderLabel: business.slice(0, 120) || "A business",
      businessId: event.businessId,
      subject: subject.slice(0, 200),
      body: body.slice(0, 2000),
      // Only a claim to a demo P.O. Box gets here: nothing was posted.
      simulated: true,
      source: "handover",
      dedupeKey: `parcel:${event.holdingId}`,
    });
  }
}
