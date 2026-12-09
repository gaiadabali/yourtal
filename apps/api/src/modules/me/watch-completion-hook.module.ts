import { Module } from "@nestjs/common";
import { WATCH_COMPLETION_HOOK } from "../watch/watch-completion-hook";
import { GodDrawCompletionHook } from "../offers/competition/god-draw-completion-hook";
import { GodDrawService } from "../offers/competition/god-draw.service";
import { OffersModule } from "../offers/offers.module";
import { MeModule } from "./me.module";
import { RealWatchCompletionHook } from "./watch-completion-streak-hook";

/**
 * 5.5.d's binding point. `WatchModule` may not import `MeModule` directly
 * (`watch-completion-hook.ts`'s own header: watch is the lower-level
 * module here), so this is the neutral module in between — it imports
 * `MeModule` for `StreakService`, and is what `WatchModule` imports instead
 * of providing `NoopWatchCompletionHook` locally.
 *
 * WP5-T3 adds GOD's draw after the streak: `OffersModule` for `GodDrawService`, which does
 * nothing while GOD_DRAW is off.
 */
@Module({
  imports: [MeModule, OffersModule],
  providers: [
    RealWatchCompletionHook,
    {
      provide: WATCH_COMPLETION_HOOK,
      useFactory: (streak: RealWatchCompletionHook, godDraws: GodDrawService) =>
        new GodDrawCompletionHook(streak, godDraws),
      inject: [RealWatchCompletionHook, GodDrawService],
    },
  ],
  exports: [WATCH_COMPLETION_HOOK],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class WatchCompletionHookModule {}
