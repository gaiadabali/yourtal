import { SPAMBANK_QUEUES } from "@yourtal/contracts/spambank/events";
import { expireDue } from "../../../api/src/modules/spambank/reach/invoices.store";
import { releasePaid } from "../../../api/src/modules/spambank/reach/move";
import { loadSpambankConfig, spambankDriver, spambankPool } from "../spambank-runtime";
import { defineJob } from "../job";

/**
 * Pay-to-reach housekeeping, every 2 minutes: unpaid invoices past their expiry become `expired` (the
 * message stays in Junk), and paid ones have their message moved to the Inbox. Off unless
 * SPAMBANK_PAY_TO_REACH=simulated; a paid invoice left from an earlier run is still released.
 */
export const job = defineJob({
  queue: SPAMBANK_QUEUES.reachSweep,
  schedule: "*/2 * * * *",
  async handle(_queued, { config }) {
    const pool = spambankPool(config);
    const now = (): Date => new Date();
    const expired =
      loadSpambankConfig().payToReach === "simulated" ? await expireDue(pool, now()) : 0;
    const result = await releasePaid(pool, spambankDriver(), now);
    if (expired + result.released + result.failed > 0) {
      console.error(
        `[spambank] reach sweep: ${String(expired)} expired, ${String(result.released)} released, ` +
          `${String(result.failed)} left for the next run`,
      );
    }
  },
});
