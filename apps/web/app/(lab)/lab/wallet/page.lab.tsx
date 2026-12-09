import type { WalletActivity } from "@yourtal/contracts/reward/wallet-activity";
import type { WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import { WalletHoldingsSection } from "@/features/wallet/wallet-holdings";

/**
 * `/lab/wallet`: the real holdings section with the cash card on and a history under each
 * card, so the rendered gate can measure and axe it at 390 px and 1280 px.
 */
const HOLDINGS = {
  region: "AU",
  points: { availablePoints: 1240, pendingPoints: 60 },
  cash: {
    simulated: true,
    topUpEnabled: true,
    currency: "AUD",
    availableMinor: 1_250,
    pendingMinor: 300,
  },
  vouchers: { items: [], hasMore: false },
  businessPoints: [
    { businessId: "biz-1", businessName: "Bean Co", programme: "Bean Club", points: 40 },
  ],
  freebies: [
    {
      holdingId: "00000000-0000-4000-8000-000000000101",
      kind: "freebie",
      title: "Free coffee",
      businessId: "biz-1",
      businessName: "Bean Co",
      quantity: 1,
      state: "ready",
      earnedAt: "2026-12-01T00:00:00.000Z",
      expiresAt: "2026-12-20T00:00:00.000Z",
      campaignId: null,
    },
  ],
  prizes: [],
  entries: [],
  gifts: [],
} as unknown as WalletHoldings;

const ACTIVITY: WalletActivity = {
  items: [
    {
      type: "cash",
      kind: "outlet_spend",
      currency: "AUD",
      amountMinor: -500,
      label: "Bean Co",
      at: "2026-12-04T00:00:00.000Z",
    },
    {
      type: "item",
      itemKind: "freebie",
      event: "earned",
      title: "Free coffee",
      quantity: 1,
      at: "2026-12-03T00:00:00.000Z",
    },
    {
      type: "cash",
      kind: "top_up",
      currency: "AUD",
      amountMinor: 2_000,
      at: "2026-12-02T00:00:00.000Z",
    },
  ],
};

export default function LabWalletPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6">
      <h1 className="font-display text-headline text-fg">Wallet</h1>
      <div data-testid="wallet-holdings">
        <WalletHoldingsSection
          holdings={HOLDINGS}
          locale="en-AU"
          nowMs={Date.parse("2026-12-05T00:00:00.000Z")}
          activity={ACTIVITY}
        />
      </div>
    </main>
  );
}
