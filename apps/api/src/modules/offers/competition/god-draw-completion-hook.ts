import { Logger } from "@nestjs/common";
import type { WatchCompletionEvent, WatchCompletionHook } from "../../watch/watch-completion-hook";
import type { GodDrawService } from "./god-draw.service";

/**
 * WP5-T3: a granted completion enters the member in their state's GOD draw. Runs after the
 * other listeners and never throws: the points are already paid, and a draw problem must not
 * turn a good completion into a 500. A miss is retried by the member's next completion.
 */
export class GodDrawCompletionHook implements WatchCompletionHook {
  private readonly logger = new Logger(GodDrawCompletionHook.name);

  constructor(
    private readonly first: WatchCompletionHook,
    private readonly godDraws: Pick<GodDrawService, "enterOnCompletion">,
  ) {}

  async onWatchCompleted(event: WatchCompletionEvent): Promise<void> {
    await this.first.onWatchCompleted(event);
    try {
      await this.godDraws.enterOnCompletion(event);
    } catch (error) {
      this.logger.warn(
        `GOD draw entry failed (session=${event.sessionId}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
