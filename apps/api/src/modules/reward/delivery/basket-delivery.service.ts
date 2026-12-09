import { Inject, Injectable, Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { CampaignScoringRule } from "@yourtal/contracts/campaign";
import type { Region } from "@yourtal/contracts/region";
import { planBasketDelivery, type DeliveryPlan } from "@yourtal/contracts/reward/basket-delivery";
import { deliveredItemsFrom, type DeliveredItem } from "@yourtal/contracts/reward/delivered-item";
import { basketLineKindSchema } from "@yourtal/contracts/reward/reward-instrument";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import {
  VOUCHER_INTERNAL_CLIENT,
  type VoucherInternalClient,
} from "../../../shared/voucher-client/voucher-internal-client";
import { AvatarService } from "../../avatar/avatar.service";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import { REWARD_CASH_SIM_ENABLED } from "../reward.tokens";
import { deliverCompetitionEntry } from "./competition-entry-delivery";
import { LOYALTY_PARTNER_CREDIT, type LoyaltyPartnerCredit } from "./loyalty-partner-credit";

export interface DeliveryRequest {
  readonly userId: string;
  readonly region: Region;
  readonly campaignId: string;
  readonly scoringRule: CampaignScoringRule;
  readonly asked: number;
  /** This attempt's score; a lower score than one already paid delivers nothing new. */
  readonly correct: number;
}

/** The plan that ran, plus what the member holds from this campaign now (WP3-T2). */
export type BasketDeliveryResult = DeliveryPlan & { readonly items: readonly DeliveredItem[] };

interface PendingVoucher {
  readonly sagaId: string;
  readonly listingId: string;
  readonly title: string;
}

interface PendingCredit {
  readonly holdingId: string;
  readonly programme: string;
  readonly points: number;
  readonly businessId: string;
  /** The line's own word for its points; null means "points". */
  readonly pointsLabel: string | null;
}

/**
 * Delivers a campaign's basket to one member (docs/16 AA1): after the first
 * grant, and again after every retry, reusing the best-score rule. Every
 * write is idempotent per (member, campaign, line) and the pool is read and
 * moved under its row lock, so a retried or concurrent call never pays twice.
 * Points are not here: the ledger pays them, as before.
 */
@Injectable()
export class BasketDelivery {
  private readonly logger = new Logger(BasketDelivery.name);

  constructor(
    @Inject(CAMPAIGN_DB) private readonly db: AppDb,
    @Inject(VOUCHER_INTERNAL_CLIENT) private readonly vouchers: VoucherInternalClient,
    @Inject(LOYALTY_PARTNER_CREDIT) private readonly loyalty: LoyaltyPartnerCredit,
    @Inject(REWARD_CASH_SIM_ENABLED) private readonly cashSimEnabled: boolean,
    private readonly avatars: AvatarService,
  ) {}

  /** Never throws: a basket problem must not undo or block the points already paid. */
  async deliverSafely(request: DeliveryRequest): Promise<BasketDeliveryResult | null> {
    try {
      return await this.deliver(request);
    } catch (error) {
      this.logger.error(
        `basket delivery failed for campaign ${request.campaignId}: ${error instanceof Error ? error.message : "unknown"}`,
      );
      return null;
    }
  }

  async deliver(request: DeliveryRequest): Promise<BasketDeliveryResult | null> {
    const { userId, campaignId } = request;
    const vouchers: PendingVoucher[] = [];
    const credits: PendingCredit[] = [];
    const plan = await this.db.transaction(async (tx) => {
      const pool = await tx.execute<{
        cash_currency: string | null;
        cash_deposit_minor: string;
        cash_per_viewer_minor: string;
        cash_threshold_correct: number | null;
        cash_paid_minor: string;
        cash_refunded_minor: string;
        deposit_paid_at: Date | null;
        settled_at: Date | null;
        title: string;
        business_id: string;
      }>(sql`
        SELECT b.cash_currency, b.cash_deposit_minor, b.cash_per_viewer_minor, b.cash_threshold_correct,
               b.cash_paid_minor, b.cash_refunded_minor, b.deposit_paid_at, b.settled_at,
               c.title, c.business_id::text AS business_id
          FROM reward.campaign_basket b JOIN campaign.campaigns c ON c.id = b.campaign_id
         WHERE b.campaign_id = ${campaignId}
           FOR UPDATE OF b`);
      const basket = pool.rows[0];
      if (basket === undefined) return null;

      const lines = await tx.execute<{
        line_no: number;
        kind: string;
        title: string;
        units_per_viewer: number;
        threshold_correct: number | null;
        max_units: string | null;
        issued_units: string;
        listing_id: string | null;
        competition_id: string | null;
        valid_days: number | null;
        points_label: string | null;
      }>(sql`SELECT line_no, kind, title, units_per_viewer, threshold_correct, max_units, issued_units,
                    listing_id, competition_id::text AS competition_id, valid_days, points_label
               FROM reward.basket_line WHERE campaign_id = ${campaignId} ORDER BY line_no`);
      const held = await tx.execute<{ line_no: number }>(sql`
        SELECT line_no FROM reward.holding WHERE campaign_id = ${campaignId} AND line_no IS NOT NULL
           AND external_ref LIKE ${`basket:${campaignId}:%:${userId}`}
        UNION SELECT line_no FROM reward.voucher_issue WHERE campaign_id = ${campaignId} AND user_id = ${userId}
        -- A competition line is issued once the member holds an entry in its draw, by any route.
        UNION SELECT l.line_no FROM reward.basket_line l
                JOIN competition.entry e ON e.competition_id = l.competition_id AND e.user_id = ${userId}
               WHERE l.campaign_id = ${campaignId}`);
      const paid = await tx.execute<{ total: string | null }>(sql`
        SELECT sum(amount_minor) AS total FROM reward.cash_sim_entry
         WHERE user_id = ${userId} AND campaign_id = ${campaignId} AND kind = 'earn'`);

      const cashOn =
        this.cashSimEnabled &&
        basket.cash_currency !== null &&
        Number(basket.cash_deposit_minor) > 0;
      const plan = planBasketDelivery({
        scoringRule: request.scoringRule,
        asked: request.asked,
        correct: request.correct,
        cash: cashOn
          ? {
              depositMinor: Number(basket.cash_deposit_minor),
              perViewerMinor: Number(basket.cash_per_viewer_minor),
              paidMinor: Number(basket.cash_paid_minor),
              refundedMinor: Number(basket.cash_refunded_minor),
              thresholdCorrect: basket.cash_threshold_correct,
              // A settled pool has been refunded: nothing more pays from it.
              funded: basket.deposit_paid_at !== null && basket.settled_at === null,
            }
          : null,
        lines: lines.rows.map((line) => ({
          lineNo: line.line_no,
          kind: basketLineKindSchema.parse(line.kind),
          unitsPerViewer: line.units_per_viewer,
          thresholdCorrect: line.threshold_correct,
          maxUnits: line.max_units === null ? null : Number(line.max_units),
          issuedUnits: Number(line.issued_units),
        })),
        cashAlreadyPaidMinor: Number(paid.rows[0]?.total ?? 0),
        linesAlreadyIssued: new Set(held.rows.map((row) => row.line_no)),
      });

      if (plan.cashMinor > 0 && basket.cash_currency !== null) {
        const ref = `basket-cash:${campaignId}:${userId}:${String(plan.cashTargetMinor)}`;
        await tx.execute(sql`
          INSERT INTO reward.cash_sim_entry (user_id, region, currency, amount_minor, kind, campaign_id, external_ref, label)
          VALUES (${userId}, ${request.region}, ${basket.cash_currency}, ${plan.cashMinor}, 'earn', ${campaignId}, ${ref}, ${basket.title.slice(0, 120)})`);
        await tx.execute(sql`
          UPDATE reward.campaign_basket SET cash_paid_minor = cash_paid_minor + ${plan.cashMinor}, updated_at = now()
           WHERE campaign_id = ${campaignId}`);
        await tx.execute(sql`
          INSERT INTO reward.cash_pool_event (campaign_id, region, currency, kind, amount_minor, external_ref)
          VALUES (${campaignId}, ${request.region}, ${basket.cash_currency}, 'payout', ${plan.cashMinor}, ${ref})`);
      }

      for (const issue of plan.lines) {
        const line = lines.rows.find((row) => row.line_no === issue.lineNo);
        if (line === undefined) continue;
        if (issue.kind === "competition_entry") {
          // Its own path: the entry and its holding are one write, and nothing is counted unless made.
          const entered = await this.enterCompetition(
            tx,
            request,
            issue.lineNo,
            line.competition_id,
          );
          if (entered) {
            await tx.execute(sql`
              UPDATE reward.basket_line SET issued_units = issued_units + 1
               WHERE campaign_id = ${campaignId} AND line_no = ${issue.lineNo}`);
          }
          continue;
        }
        const ref = `basket:${campaignId}:${String(issue.lineNo)}:${userId}`;
        await tx.execute(sql`
          UPDATE reward.basket_line SET issued_units = issued_units + ${issue.units}
           WHERE campaign_id = ${campaignId} AND line_no = ${issue.lineNo}`);
        if (issue.kind === "voucher") {
          if (line.listing_id === null) continue;
          await tx.execute(sql`
            INSERT INTO reward.voucher_issue (saga_id, campaign_id, line_no, user_id, region, state)
            VALUES (${ref}, ${campaignId}, ${issue.lineNo}, ${userId}, ${request.region}, 'reserved')`);
          vouchers.push({ sagaId: ref, listingId: line.listing_id, title: line.title });
          continue;
        }
        const inserted = await tx.execute<{ id: string }>(sql`
          INSERT INTO reward.holding (user_id, region, kind, campaign_id, line_no, business_id, title, quantity,
                                      expires_at, external_ref, claim_step)
          VALUES (${userId}, ${request.region}, ${issue.kind}, ${campaignId}, ${issue.lineNo}, ${basket.business_id},
                  ${line.title}, ${issue.units},
                  ${line.valid_days === null ? null : sql`now() + make_interval(days => ${line.valid_days})`},
                  ${ref}, ${issue.kind === "prize" ? "to_claim" : null})
          RETURNING id`);
        const holdingId = inserted.rows[0]?.id;
        if (holdingId === undefined) continue;
        await tx.execute(sql`
          INSERT INTO reward.holding_event (user_id, region, item_kind, holding_id, title, quantity, event, external_ref)
          VALUES (${userId}, ${request.region}, ${issue.kind}, ${holdingId}, ${line.title}, ${issue.units}, 'earned', ${`earned:${ref}`})`);
        if (issue.kind === "business_points") {
          credits.push({
            holdingId,
            programme: line.title,
            points: issue.units,
            businessId: basket.business_id,
            pointsLabel: line.points_label,
          });
        }
      }
      return plan;
    });
    if (plan === null) return null;

    for (const voucher of vouchers) await this.issueVoucher(request, voucher);
    for (const credit of credits) await this.creditPartner(request, credit);
    return { ...plan, items: await this.heldItems(userId, campaignId) };
  }

  /**
   * What this member holds from this campaign: its holdings plus activated vouchers. Read back
   * rather than taken from the plan, so a replayed or retried completion lists the same lines.
   * A voucher whose reserve or activate failed stays `failed` and is not listed.
   */
  async heldItems(userId: string, campaignId: string): Promise<readonly DeliveredItem[]> {
    const held = await this.db.execute<{
      line_no: number;
      kind: string;
      title: string;
      quantity: string;
      demo_draw: boolean;
    }>(sql`
      SELECT h.line_no, h.kind, h.title, h.quantity::text AS quantity,
             coalesce(c.mode = 'staging_simulation', false) AS demo_draw
        FROM reward.holding h
        LEFT JOIN reward.basket_line l ON l.campaign_id = h.campaign_id AND l.line_no = h.line_no
        LEFT JOIN competition.competition c ON c.id::text = l.competition_id::text AND h.kind = 'competition_entry'
       WHERE h.user_id = ${userId} AND h.campaign_id = ${campaignId} AND h.line_no IS NOT NULL
       ORDER BY h.line_no`);
    const vouchers = await this.db.execute<{ line_no: number; title: string }>(sql`
      SELECT v.line_no, l.title
        FROM reward.voucher_issue v
        JOIN reward.basket_line l ON l.campaign_id = v.campaign_id AND l.line_no = v.line_no
       WHERE v.user_id = ${userId} AND v.campaign_id = ${campaignId} AND v.state = 'activated'`);
    return deliveredItemsFrom(
      held.rows.flatMap((row) => {
        const kind = basketLineKindSchema.parse(row.kind);
        if (kind === "voucher") return [];
        return [
          {
            lineNo: row.line_no,
            kind,
            title: row.title,
            quantity: Number(row.quantity),
            demoDraw: row.demo_draw,
          },
        ];
      }),
      vouchers.rows.map((row) => ({ lineNo: row.line_no, title: row.title })),
    );
  }

  /** A failure here (the avatar read) skips this line only; it is issued on the next delivery. */
  private async enterCompetition(
    tx: Parameters<Parameters<AppDb["transaction"]>[0]>[0],
    request: DeliveryRequest,
    lineNo: number,
    competitionId: string | null,
  ): Promise<boolean> {
    if (competitionId === null) {
      this.logger.warn(
        `campaign ${request.campaignId} line ${String(lineNo)} names no competition: no entry made`,
      );
      return false;
    }
    try {
      return await deliverCompetitionEntry(tx, this.avatars, {
        userId: request.userId,
        region: request.region,
        campaignId: request.campaignId,
        lineNo,
        competitionId,
        now: new Date(),
      });
    } catch (error) {
      this.logger.error(
        `competition entry for campaign ${request.campaignId} line ${String(lineNo)} failed: ${error instanceof Error ? error.message : "unknown"}`,
      );
      return false;
    }
  }

  /** Mints one voucher from the line's listing stock; a refusal is recorded, not retried here. */
  private async issueVoucher(request: DeliveryRequest, voucher: PendingVoucher): Promise<void> {
    const reserved = await this.vouchers.reserve({
      listingId: voucher.listingId,
      sagaId: voucher.sagaId,
    });
    const activated = reserved.isOk()
      ? await this.vouchers.activate({ sagaId: voucher.sagaId, ownerId: request.userId })
      : reserved;
    if (activated.isErr()) {
      this.logger.warn(`basket voucher ${voucher.sagaId} not issued: ${activated.error.code}`);
      await this.db.execute(
        sql`UPDATE reward.voucher_issue SET state = 'failed' WHERE saga_id = ${voucher.sagaId}`,
      );
      return;
    }
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`UPDATE reward.voucher_issue SET state = 'activated', voucher_id = ${activated.value.voucherId}
                            WHERE saga_id = ${voucher.sagaId}`);
      await tx.execute(sql`
        INSERT INTO reward.holding_event (user_id, region, item_kind, title, quantity, event, external_ref)
        VALUES (${request.userId}, ${request.region}, 'voucher', ${voucher.title}, 1, 'earned', ${`earned:${voucher.sagaId}`})
        ON CONFLICT (external_ref) DO NOTHING`);
    });
  }

  private async creditPartner(request: DeliveryRequest, credit: PendingCredit): Promise<void> {
    const outcome = await this.loyalty.credit(
      {
        businessId: credit.businessId,
        programme: credit.programme,
        memberRef: `holding:${credit.holdingId}`,
        points: credit.points,
        region: request.region,
        ...(credit.pointsLabel === null ? {} : { pointsLabel: credit.pointsLabel }),
      },
      { holdingId: credit.holdingId, userId: request.userId },
    );
    await this.db.execute(sql`
      UPDATE reward.holding SET partner_credit_state = ${outcome.ok ? "credited" : "failed"},
                                partner_credit_ref = ${outcome.ok ? outcome.ref : null}
       WHERE id = ${credit.holdingId}`);
  }
}
