import type { BroadcastMedium, ParticipationChannel } from "@yourtal/contracts/participation";
import type { ChannelBreakdownRow } from "@yourtal/contracts/report";

/** One batch channel's redemptions that were not voided, before the cohort floor. */
export interface ChannelRedemptionCount {
  readonly channel: ParticipationChannel;
  /** Only `broadcast_response` batches carry one; `null` for the rest and for older batches. */
  readonly medium: BroadcastMedium | null;
  readonly redemptions: number;
}

/**
 * WP5-T5: a channel with fewer than the floor's redemptions is hidden (`null`), not shown as a
 * number or a zero, the same rule every other group on a report follows (F12).
 */
export function floorChannelBreakdown(
  counts: readonly ChannelRedemptionCount[],
  floor: number,
): ChannelBreakdownRow[] {
  return counts.map(({ channel, medium, redemptions }) => ({
    channel,
    medium,
    redemptions: redemptions < floor ? null : redemptions,
  }));
}
