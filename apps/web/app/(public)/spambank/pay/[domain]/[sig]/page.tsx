import { SenderPayScreen } from "@/features/spambank/reach/sender-pay-screen";

export const dynamic = "force-dynamic";

/** `/spambank/pay/:domain/:sig`: where a notice's pay link lands. Opens read-only; the buttons act. */
export default async function SpambankPayPage(props: PageProps<"/spambank/pay/[domain]/[sig]">) {
  const { domain, sig } = await props.params;
  return <SenderPayScreen domain={decodeURIComponent(domain)} sig={decodeURIComponent(sig)} />;
}
