import { getTranslations } from "next-intl/server";
import { Button } from "@yourtal/ui/button";
import { Section } from "@yourtal/ui/section";

/** A way in to `/redeem` from Me, for a member holding a code from an ad, a letter, a text or an event. */
export async function MeRedeemSection() {
  const t = await getTranslations("participation.redeem.me");
  return (
    <Section title={t("heading")} description={t("body")}>
      <div>
        <Button asChild variant="secondary" size="sm">
          <a href="/redeem">{t("cta")}</a>
        </Button>
      </div>
    </Section>
  );
}
