import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ErrorState } from "@yourtal/ui/error-state";
import { PageContainer } from "@yourtal/ui/page-container";
import { Text } from "@yourtal/ui/text";
import { getAvatarInbox } from "@/features/avatar/inbox/avatar-inbox-data";
import { InboxList } from "@/features/avatar/inbox/inbox-list";
import { isForbidden } from "@/features/offers/offers-result";

/**
 * `/me/avatar-inbox`: the texts and post sent to the avatar's number and P.O. Box. Where the API
 * says the inbox is not available (the feature is off, or the account is on hold) the page is a
 * 404, never an empty screen. Email is Spambank's, so a line points there.
 */
export default async function AvatarInboxPage() {
  const [t, inbox] = await Promise.all([getTranslations("avatarInbox"), getAvatarInbox()]);

  if (inbox.ok ? !inbox.data.available : isForbidden(inbox.error)) notFound();
  if (!inbox.ok && inbox.error.kind === "http" && inbox.error.status === 404) notFound();

  return (
    <PageContainer width="narrow" className="flex flex-col gap-6 py-6">
      <Link
        href="/me"
        className="inline-flex min-h-11 w-fit items-center text-label font-sans font-semibold text-accent-text hover:underline"
      >
        {t("back")}
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-headline font-bold text-fg">{t("title")}</h1>
        <p className="max-w-prose text-body font-sans text-fg-muted">{t("intro")}</p>
        <Text size="body-sm" tone="muted" className="mt-1">
          {t("emailLine")}{" "}
          <Link
            href="/mail"
            className="inline-flex min-h-11 items-center text-accent-text underline"
          >
            {t("emailCta")}
          </Link>
        </Text>
      </div>
      {inbox.ok ? (
        <InboxList initial={inbox.data} />
      ) : (
        <ErrorState
          headingLevel={2}
          title={t("loadFailedTitle")}
          description={t("loadFailedBody")}
        />
      )}
    </PageContainer>
  );
}
