import type { Pool } from "pg";
import { createPool } from "../pool";
import type { Job } from "pg-boss";
import { CAMPAIGN_PUBLISHED_QUEUE } from "@yourtal/contracts/studio/campaign-published-event";
import type { CampaignPublishedEvent } from "@yourtal/contracts/studio/campaign-published-event";
import { reachesAudience } from "@yourtal/contracts/audience/audience";
import type { Audience } from "@yourtal/contracts/audience/audience";
import { ageYearsFrom, isAdultAge } from "@yourtal/jurisdiction/age";
import { createSimulatedPush } from "@yourtal/drivers/push";
import { defineJob } from "../job";
import type { JobContext } from "../job";
import { isPushEnabledFor } from "../push-default";

/**
 * TASKS.md 7.3.g (moved from 5.5.b by F40): turns a `campaign.published`
 * event (7.3.f — emitted the moment a campaign's lifecycle_state becomes
 * `live`) into a `me.notification` row plus a simulated push for every
 * follower of that business in its own region. Modelled directly on
 * `points-unlocked-notify.ts` — same raw-`pg` reasoning (no Drizzle client
 * in `apps/worker`), same notification-preference read before pushing.
 */
let pool: Pool | undefined;
function poolFor(databaseUrl: string): Pool {
  pool ??= createPool(databaseUrl);
  return pool;
}

const push = createSimulatedPush();

const CATEGORY = "campaign_published";

export const job = defineJob<CampaignPublishedEvent>({
  queue: CAMPAIGN_PUBLISHED_QUEUE,
  async handle(jobRecord: Job<CampaignPublishedEvent>, { config }: JobContext) {
    const event = jobRecord.data;
    const client = poolFor(config.databaseUrl);

    // Region-scoped even though `business_id` alone would already be
    // unambiguous (F2: a business belongs to exactly one region) — matching
    // the same defensive double-key every other cross-schema query in this
    // codebase uses rather than trusting the join to be enough on its own.
    const followers = await client.query<{ user_id: string; date_of_birth: string | null }>(
      `SELECT f.user_id, p.date_of_birth
         FROM me.follow f
         LEFT JOIN identity.user_profile p ON p.user_id = f.user_id
        WHERE f.business_id = $1 AND f.region = $2`,
      [event.businessId, event.region],
    );
    if (followers.rows.length === 0) return;

    // 12.1.b: the audience wall reaches notifications too -- a follower who
    // cannot see an `adult`/`parents` campaign must not be told it
    // exists. `audience` defaults to `"all_ages"` when the campaign row is
    // gone by the time this runs (a race with a later unpublish, not a real
    // production path for an event that only fires once a campaign IS
    // live) -- the safe direction for a DEFAULT to fail is "notify", since
    // this is a convenience, not an authorization boundary the way
    // `campaign_view.yaml`'s own wall is.
    const campaignRow = await client.query<{ audience: Audience }>(
      `SELECT audience FROM campaign.campaigns WHERE id = $1`,
      [event.campaignId],
    );
    const audience = campaignRow.rows[0]?.audience ?? "all_ages";
    const now = new Date();
    const reachable = followers.rows.filter((follower) => {
      if (audience === "all_ages") return true;
      // No profile row (a test fixture, or a race with account deletion) --
      // fail closed: cannot prove this follower is an adult, so they are
      // skipped rather than guessed at. So is a legacy under-18 account.
      if (follower.date_of_birth === null) return false;
      if (!isAdultAge(ageYearsFrom(follower.date_of_birth, now))) return false;
      return reachesAudience(audience, { ageBand: "adult" });
    });
    if (reachable.length === 0) return;

    const title = "New from a channel you follow";
    const body = "A business you follow just published a new campaign to watch and earn.";

    for (const follower of reachable) {
      await client.query(
        `INSERT INTO me.notification (user_id, region, category, title, body, metadata)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          follower.user_id,
          event.region,
          CATEGORY,
          title,
          body,
          JSON.stringify({ campaignId: event.campaignId, businessId: event.businessId }),
        ],
      );

      if (!(await isPushEnabledFor(client, follower.user_id, CATEGORY))) continue;

      await push.send({
        // Per-follower, not per-event: one event fans out to many
        // recipients, and each is its own idempotent send.
        idempotencyKey: `${event.idempotencyKey}:${follower.user_id}`,
        to: follower.user_id,
        region: event.region,
        category: CATEGORY,
        title,
        body,
      });
    }
  },
});
