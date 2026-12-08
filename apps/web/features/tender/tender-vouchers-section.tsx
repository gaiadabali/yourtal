import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Heading } from "@yourtal/ui/heading";
import { Text } from "@yourtal/ui/text";
import { getRegion } from "@/features/region/get-region";
import { listTenderAwards } from "./tender-data";
import { TenderAwardVoucher } from "./tender-award-voucher";

/**
 * The wallet's "Tender vouchers": simulated vouchers from offers the member accepted. A server
 * component streamed in behind a Suspense boundary, so it adds no JavaScript to the wallet route
 * and a slow read never holds the wallet back. A refused (403) or a failed read shows nothing.
 */
export async function TenderVouchersSection() {
  const [result, region, t] = await Promise.all([
    listTenderAwards(),
    getRegion(),
    getTranslations("tender.wallet"),
  ]);
  if (!result.ok) return null;
  const { awards } = result.data;

  return (
    <section aria-labelledby="wallet-tender-vouchers" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Heading id="wallet-tender-vouchers" level={2} size="headline">
          {t("heading")}
        </Heading>
        <Text tone="muted" className="max-w-prose">
          {t("intro")}
        </Text>
      </div>
      {awards.length === 0 ? (
        <div className="flex flex-col items-start gap-2">
          <Text size="body-sm" tone="muted">
            {t("empty")}
          </Text>
          <Link
            href="/tenders/new"
            className="text-label font-semibold text-accent-text hover:underline"
          >
            {t("cta")}
          </Link>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {awards.map((award) => (
            <li key={award.awardId} className="flex flex-col">
              <TenderAwardVoucher award={award} region={region} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
