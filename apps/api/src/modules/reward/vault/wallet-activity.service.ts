import { Inject, Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import {
  walletActivitySchema,
  type HoldingEvent,
  type WalletActivity,
  type WalletActivityItem,
} from "@yourtal/contracts/reward/wallet-activity";
import type { CashEntryKind } from "@yourtal/contracts/reward/wallet-cash";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import { REWARD_CASH_SIM_ENABLED } from "../reward.tokens";

const LIMIT = 200;

/** `GET /api/wallet/activity` (docs/16 AA3): cash lines and item events, newest first. */
@Injectable()
export class WalletActivityService {
  constructor(
    @Inject(CAMPAIGN_DB) private readonly db: AppDb,
    @Inject(REWARD_CASH_SIM_ENABLED) private readonly cashSimEnabled: boolean,
  ) {}

  async list(userId: string): Promise<WalletActivity> {
    const items: WalletActivityItem[] = [];
    if (this.cashSimEnabled) {
      const cash = await this.db.execute<{
        kind: CashEntryKind;
        currency: "AUD" | "IDR";
        amount_minor: string;
        label: string | null;
        created_at: Date;
      }>(sql`SELECT kind, currency, amount_minor, label, created_at FROM reward.cash_sim_entry
              WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT ${LIMIT}`);
      for (const row of cash.rows) {
        items.push({
          type: "cash",
          kind: row.kind,
          currency: row.currency,
          amountMinor: Number(row.amount_minor),
          ...(row.label === null ? {} : { label: row.label }),
          at: new Date(row.created_at).toISOString(),
        });
      }
    }
    const events = await this.db.execute<{
      item_kind: Extract<WalletActivityItem, { type: "item" }>["itemKind"];
      event: HoldingEvent;
      title: string;
      quantity: string;
      counterpart_avatar: string | null;
      created_at: Date;
    }>(sql`SELECT item_kind, event, title, quantity, counterpart_avatar, created_at FROM reward.holding_event
            WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT ${LIMIT}`);
    for (const row of events.rows) {
      items.push({
        type: "item",
        itemKind: row.item_kind,
        event: row.event,
        title: row.title,
        quantity: Number(row.quantity),
        ...(row.counterpart_avatar === null ? {} : { counterpartAvatar: row.counterpart_avatar }),
        at: new Date(row.created_at).toISOString(),
      });
    }
    items.sort((a, b) => b.at.localeCompare(a.at));
    return walletActivitySchema.parse({ items: items.slice(0, LIMIT) });
  }
}
