import { notFound } from "next/navigation";
import {
  OFFERS_LAB_SCREENS,
  OffersLabScreenView,
  type OffersLabScreen,
} from "@/features/offers/offers-lab-screens";

/** `/lab/offers/<screen>`: one new screen on fixture data, for the rendered axe gate. */
export default async function LabOffersPage(props: { params: Promise<{ screen: string }> }) {
  const { screen } = await props.params;
  if (!(OFFERS_LAB_SCREENS as readonly string[]).includes(screen)) notFound();
  return <OffersLabScreenView screen={screen as OffersLabScreen} />;
}
