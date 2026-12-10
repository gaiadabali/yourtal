import type { CashPoolLedger } from "@yourtal/contracts/reward/cash-pool";
import { CampaignBasketDeposit } from "@/features/studio/campaign-builder/campaign-basket-deposit";
import { ClientMessages } from "@/features/shell/client-messages";
import { LabFormatPicker } from "./format-picker";

/**
 * `/lab/studio`: the basket's deposit panel (paid, with payouts, reconciled) and the format
 * picker of a new campaign, without a business session. The ledger is handed in, not read.
 */
const LEDGER = {
  campaignId: "00000000-0000-4000-8000-000000000001",
  currency: "AUD",
  depositState: "paid",
  depositMinor: 10_000,
  paidOutMinor: 2_500,
  refundedMinor: 0,
  heldMinor: 7_500,
  settled: false,
  reconciled: true,
  uplift: { enabled: false, depositMinor: 0, spentMinor: 0, refundedMinor: 0, heldMinor: 0 },
  simulated: true,
  events: [
    { kind: "deposit", amountMinor: 10_000, railRef: "SIM-1", at: "2026-12-01T00:00:00.000Z" },
    { kind: "payout", amountMinor: 2_500, railRef: null, at: "2026-12-02T00:00:00.000Z" },
  ],
} as unknown as CashPoolLedger;

export default function LabStudioPage() {
  return (
    <ClientMessages namespaces={["studio"]}>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-6">
        <h1 className="font-display text-headline text-fg">Studio</h1>
        <section data-testid="studio-basket" className="flex flex-col gap-3">
          <h2 className="text-title font-sans font-semibold text-fg">Basket</h2>
          <CampaignBasketDeposit
            businessId="00000000-0000-4000-8000-000000000601"
            campaignId={LEDGER.campaignId}
            initialLedger={LEDGER}
          />
        </section>
        <section data-testid="studio-format-picker" className="flex flex-col gap-3">
          <h2 className="text-title font-sans font-semibold text-fg">New campaign</h2>
          <LabFormatPicker />
        </section>
      </main>
    </ClientMessages>
  );
}
