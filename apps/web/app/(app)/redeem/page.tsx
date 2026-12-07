import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageContainer } from "@yourtal/ui/page-container";
import { PageHeader } from "@yourtal/ui/page-header";
import { redeemCodeAction } from "@/features/participation/redeem-actions";
import { RedeemForm } from "@/features/participation/redeem-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("participation.redeem");
  return { title: `${t("heading")} · YourTal` };
}

/** `/redeem`: enter a code from an ad, a letter, a text or an event. Signed-out visitors are sent to login by `proxy.ts`. */
export default async function RedeemPage() {
  const t = await getTranslations("participation.redeem");
  return (
    <PageContainer width="narrow">
      <div className="flex flex-col gap-6 py-6">
        <PageHeader title={t("heading")} description={t("intro")} />
        <RedeemForm redeem={redeemCodeAction} />
      </div>
    </PageContainer>
  );
}
