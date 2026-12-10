import { Logger } from "@nestjs/common";
import type { EmailDriver } from "@yourtal/drivers/email";
import type { AvatarRegion } from "../contacts/avatar-contact-provider";

/** One mail to an avatar: what a notice (win, claim sent) or a business message needs. */
export interface AvatarMailInput {
  readonly userId: string;
  readonly region: AvatarRegion;
  /** Shown as the sender: "<Business> via YourTal". */
  readonly businessName: string;
  readonly subject: string;
  readonly body: string;
  /** One send per key, so a replayed event never mails twice (the email driver's idempotency key). */
  readonly dedupeKey: string;
  /** The email boundary's category; a business message is `avatar_message`. */
  readonly category?: "avatar_notice" | "avatar_message";
}

export interface AvatarMailerDeps {
  readonly email: Pick<EmailDriver, "send">;
  /** Only `emailOf` is needed: the avatar's active Spambank address. */
  readonly avatars: { emailOf(userId: string): Promise<string | null> };
  /** `AVATAR_INBOX`: nothing is mailed to an avatar while the feature is off. */
  readonly enabled: boolean;
}

const logger = new Logger("AvatarMailer");

/** The label a member sees as the sender of a business's mail. */
export const senderLabelOf = (businessName: string): string =>
  `${oneLine(businessName) || "A business"} via YourTal`;

/** Header-safe: no line breaks, no runs of spaces. */
const oneLine = (text: string): string => text.replaceAll(/\s+/g, " ").trim();

/**
 * WP4-T5: mails the AVATAR's own Spambank address, never the member's real one. The address is
 * read from the active `spambank.mailbox` alone (`emailOf`); the profile and user tables are not
 * touched, so there is no path by which the real address could become `to`. With no active mailbox,
 * or AVATAR_INBOX off, it sends nothing and answers false (the caller keeps its in-app notice).
 *
 * The email boundary has no from-name field, so the sender label travels in the subject prefix and
 * the first line of the body, and in `metadata.fromName` for a live driver that gains one. With
 * `EMAIL_DRIVER` simulated the mail lands in `platform.sim_outbox` (`/api/dev/inbox`). On staging
 * with a live driver, real delivery needs `EMAIL_LIVE_ALLOWLIST` to include the Spambank `@domain`.
 */
export class AvatarMailer {
  constructor(private readonly deps: AvatarMailerDeps) {}

  /** True when the email driver accepted the mail (a replayed `dedupeKey` answers true, once). */
  async send(input: AvatarMailInput): Promise<boolean> {
    if (!this.deps.enabled) return false;
    try {
      const to = await this.deps.avatars.emailOf(input.userId);
      if (to === null) return false;
      const label = senderLabelOf(input.businessName);
      const sent = await this.deps.email.send({
        idempotencyKey: input.dedupeKey,
        to,
        region: input.region,
        category: input.category ?? "avatar_notice",
        subject: `${label}: ${oneLine(input.subject)}`,
        body: [`From ${label}`, "", input.body, "", "YourTal · yourtal.gaiada.com"].join("\n"),
        metadata: { fromName: label },
      });
      if (sent.isErr()) {
        logger.warn(`avatar mail not sent: ${sent.error.kind}`);
        return false;
      }
      return true;
    } catch (error) {
      logger.warn(`avatar mail failed: ${String(error)}`);
      return false;
    }
  }
}
