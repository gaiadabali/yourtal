import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@yourtal/ui/button";
import { EmptyState } from "@yourtal/ui/empty-state";
import { ErrorState } from "@yourtal/ui/error-state";
import { ReachScreen } from "@/features/spambank/reach/reach-screen";
import {
  getMemberReach,
  getMemberSenders,
  isNotEnabled,
} from "@/features/spambank/reach/reach-data";

export const metadata = { title: "Pay to reach" };
export const dynamic = "force-dynamic";

/**
 * `/mail/reach`: the member's price to open, what senders paid (simulated), invoices and the senders
 * they can vote to block. The mail layout has already gated teens, a missing mailbox and a switched-off
 * feature, so this only words the three ways the reach reads can still come back.
 */
export default async function MailReachPage() {
  const t = await getTranslations("spambank.reach");
  const [overview, senders] = await Promise.all([getMemberReach(), getMemberSenders()]);

  if (isNotEnabled(overview)) {
    return (
      <EmptyState
        title={t("noMailboxTitle")}
        description={t("noMailboxBody")}
        action={
          <Button asChild>
            <Link href="/mail">{t("noMailboxCta")}</Link>
          </Button>
        }
      />
    );
  }
  if (!overview.ok) {
    return <ErrorState title={t("loadFailedTitle")} description={t("loadFailedBody")} />;
  }
  if (!overview.data.enabled) {
    return <EmptyState title={t("notOnTitle")} description={t("notOnBody")} />;
  }
  return <ReachScreen initial={overview.data} senders={senders.ok ? senders.data : null} />;
}
