import { useTranslations } from "next-intl";
import { TENDER_CATEGORIES } from "@yourtal/contracts/tender/tender";
import { PageHeader } from "@yourtal/ui/page-header";
import { Heading } from "@yourtal/ui/heading";
import { CompetitionDetail } from "@/features/competitions/competition-detail";
import { CompetitionList } from "@/features/competitions/competition-list";
import { LibraryResults } from "@/features/library/library-results";
import { LibrarySearchForm } from "@/features/library/library-search-form";
import { CompetitionsScreen } from "@/features/studio/competitions/competitions-screen";
import { TendersScreen } from "@/features/studio/tenders/tenders-screen";
import { TenderAwardVoucher } from "@/features/tender/tender-award-voucher";
import { TenderDetail } from "@/features/tender/tender-detail";
import { TenderList } from "@/features/tender/tender-list";
import { TenderPostForm } from "@/features/tender/tender-post-form";
import {
  ACCEPTED_TENDER,
  AU_JURISDICTIONS,
  ENTERED_COMPETITION,
  ENTRY_FORM_EMAIL_ONLY,
  ENTRY_FORM_SIMULATED,
  LIBRARY_RESULT,
  LOST_COMPETITION,
  OFFERS_NOW_MS,
  OPEN_COMPETITION,
  OPEN_TENDER,
  OPEN_TENDERS_FOR_BUSINESS,
  STUDIO_COMPETITIONS,
  STUDIO_COMPETITIONS_NO_PERMIT,
  TENDER_AWARD,
  WON_COMPETITION,
} from "./offers-fixtures";

/** Every lab screen name, in one place so the spec and the page agree. */
export const OFFERS_LAB_SCREENS = [
  "competitions",
  "competition",
  "competition-email",
  "competition-won",
  "tenders",
  "tender",
  "tender-accepted",
  "tender-new",
  "library",
  "library-empty",
  "library-none",
  "studio-competitions",
  "studio-competitions-closed",
  "studio-tenders",
] as const;
export type OffersLabScreen = (typeof OFFERS_LAB_SCREENS)[number];

const BUSINESS_ID = "b0000000-0000-4000-8000-000000000001";

function Titled({
  ns,
  children,
}: {
  ns: "competitions" | "tender" | "library";
  children: React.ReactNode;
}) {
  const t = useTranslations(ns);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} {...(ns === "library" ? { description: t("intro") } : {})} />
      {children}
    </div>
  );
}

/** The new member and Studio screens on fixture data, for `/lab/offers/<screen>`. */
export function OffersLabScreenView({ screen }: { screen: OffersLabScreen }) {
  const tWallet = useTranslations("tender.wallet");
  switch (screen) {
    case "competitions":
      return (
        <Titled ns="competitions">
          <CompetitionList
            competitions={[OPEN_COMPETITION, ENTERED_COMPETITION, WON_COMPETITION]}
            mine={[ENTERED_COMPETITION, WON_COMPETITION, LOST_COMPETITION]}
            nowMs={OFFERS_NOW_MS}
          />
        </Titled>
      );
    case "competition":
      return (
        <CompetitionDetail
          competition={OPEN_COMPETITION}
          entryForm={ENTRY_FORM_SIMULATED}
          nowMs={OFFERS_NOW_MS}
        />
      );
    case "competition-email":
      return (
        <CompetitionDetail
          competition={OPEN_COMPETITION}
          entryForm={ENTRY_FORM_EMAIL_ONLY}
          nowMs={OFFERS_NOW_MS}
        />
      );
    case "competition-won":
      return (
        <CompetitionDetail competition={WON_COMPETITION} entryForm={null} nowMs={OFFERS_NOW_MS} />
      );
    case "tenders":
      return (
        <Titled ns="tender">
          <TenderList tenders={[OPEN_TENDER, ACCEPTED_TENDER]} />
        </Titled>
      );
    case "tender":
      return <TenderDetail tender={OPEN_TENDER} />;
    case "tender-accepted":
      return (
        <div className="flex flex-col gap-8">
          <TenderDetail tender={ACCEPTED_TENDER} />
          <section aria-labelledby="lab-wallet-tender" className="flex flex-col gap-3">
            <Heading id="lab-wallet-tender" level={2} size="title">
              {tWallet("heading")}
            </Heading>
            <TenderAwardVoucher award={TENDER_AWARD} region="AU" />
          </section>
        </div>
      );
    case "tender-new":
      return (
        <Titled ns="tender">
          <TenderPostForm
            currency="AUD"
            categories={TENDER_CATEGORIES}
            defaultDays={3}
            maxDays={14}
            defaultDistrict="Bondi"
          />
        </Titled>
      );
    case "library":
      return (
        <Titled ns="library">
          <LibrarySearchForm query="running shoes" />
          <LibraryResults result={LIBRARY_RESULT} query="running shoes" />
        </Titled>
      );
    case "library-empty":
      return (
        <Titled ns="library">
          <LibrarySearchForm query="" />
          <LibraryResults result={null} query="" />
        </Titled>
      );
    case "library-none":
      return (
        <Titled ns="library">
          <LibrarySearchForm query="zzzz" />
          <LibraryResults result={{ ...LIBRARY_RESULT, query: "zzzz", matches: [] }} query="zzzz" />
        </Titled>
      );
    case "studio-competitions":
      return (
        <Titled ns="competitions">
          <CompetitionsScreen
            data={STUDIO_COMPETITIONS}
            businessId={BUSINESS_ID}
            jurisdictions={AU_JURISDICTIONS}
            nowMs={OFFERS_NOW_MS}
            canEdit
          />
        </Titled>
      );
    case "studio-competitions-closed":
      return (
        <Titled ns="competitions">
          <CompetitionsScreen
            data={STUDIO_COMPETITIONS_NO_PERMIT}
            businessId={BUSINESS_ID}
            jurisdictions={[]}
            nowMs={OFFERS_NOW_MS}
            canEdit
          />
        </Titled>
      );
    case "studio-tenders":
      return (
        <Titled ns="tender">
          <TendersScreen
            data={OPEN_TENDERS_FOR_BUSINESS}
            businessId={BUSINESS_ID}
            categories={TENDER_CATEGORIES}
            canEdit
          />
        </Titled>
      );
  }
}
