/**
 * A stand-in for the part of HTMLMediaElement that `use-watch-earn-session.ts`
 * reads, so an image ad runs through the same reward loop as a video. Time
 * advances only while the image is on screen and the tab is visible, never
 * faster than real time, so "viewed for N seconds" means what it says.
 */

const TICK_MS = 250;
/** One tick never credits more than this, so a slept laptop or a throttled timer cannot hand out a long stretch at once. */
const MAX_TICK_SECONDS = 1;

interface Span {
  from: number;
  to: number;
}

export interface ImageViewClockOptions {
  /**
   * Fire "ended" the moment the minimum is reached (default). The player turns
   * this off so the quiz waits for the viewer's Continue, and calls `end()`.
   */
  autoEnd?: boolean;
  isTabVisible?: () => boolean;
}

/** The `played` shape the hook reads. */
class PlayedRanges {
  constructor(private readonly spans: readonly Span[]) {}
  get length(): number {
    return this.spans.length;
  }
  start(index: number): number {
    return this.spans[index]?.from ?? 0;
  }
  end(index: number): number {
    return this.spans[index]?.to ?? 0;
  }
}

export class ImageViewClock extends EventTarget {
  readonly duration: number;
  readonly readyState = 4;
  paused = true;
  ended = false;
  seeking = false;
  /** Held at 1 by the hook; the clock never runs at any other speed. */
  playbackRate = 1;

  private time = 0;
  private closed: Span[] = [];
  private runFrom: number | null = null;
  private onScreen = true;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private readonly autoEnd: boolean;
  private readonly isTabVisible: () => boolean;

  constructor(minViewSeconds: number, options: ImageViewClockOptions = {}) {
    super();
    this.duration = minViewSeconds;
    this.autoEnd = options.autoEnd ?? true;
    this.isTabVisible =
      options.isTabVisible ?? (() => typeof document === "undefined" || !document.hidden);
  }

  get currentTime(): number {
    return this.time;
  }

  /** A seek, as for a media element: it ends the current run and starts a new one, and earns nothing by itself. */
  set currentTime(value: number) {
    const target = Math.min(Math.max(0, value), this.duration);
    this.seeking = true;
    this.emit("seeking");
    this.closeRun();
    this.time = target;
    // A running clock carries on from the new spot as a fresh run.
    if (this.timer !== null) this.runFrom = target;
    this.ended = false;
    this.seeking = false;
    this.emit("timeupdate");
    this.emit("seeked");
  }

  get played(): PlayedRanges {
    return new PlayedRanges(
      merge(
        this.runFrom === null
          ? this.closed
          : [...this.closed, { from: this.runFrom, to: this.time }],
      ),
    );
  }

  /** True once the whole minimum has been viewed (before `end()` when `autoEnd` is off). */
  get reachedMinimum(): boolean {
    return this.time >= this.duration;
  }

  play(): Promise<void> {
    if (this.ended || this.reachedMinimum) return Promise.resolve();
    if (this.paused) {
      this.paused = false;
      this.emit("play");
    }
    this.syncTimer();
    return Promise.resolve();
  }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.closeRun();
    this.syncTimer();
    this.emit("pause");
  }

  /** Back to the start with nothing played, as a media element's `load()` does. */
  load(): void {
    this.stopTimer();
    this.time = 0;
    this.closed = [];
    this.runFrom = null;
    this.ended = false;
    this.paused = true;
    this.emit("emptied");
    this.emit("loadstart");
    this.emit("loadedmetadata");
  }

  /** The image is on screen or not (an IntersectionObserver, or a hidden section). */
  setOnScreen(value: boolean): void {
    this.onScreen = value;
    this.syncTimer();
  }

  /** Re-checks tab visibility; call from a `visibilitychange` listener. */
  refresh(): void {
    this.syncTimer();
  }

  /** Marks the view finished (the viewer's Continue) and fires "ended". */
  end(): void {
    if (this.ended || !this.reachedMinimum) return;
    this.finish();
  }

  /** Stops timers; call when the player unmounts. */
  dispose(): void {
    this.stopTimer();
  }

  private emit(type: string): void {
    this.dispatchEvent(new Event(type));
  }

  private get running(): boolean {
    return !this.paused && !this.ended && this.onScreen && this.isTabVisible();
  }

  private syncTimer(): void {
    if (this.running) {
      if (this.timer !== null) return;
      this.lastTick = Date.now();
      this.runFrom ??= this.time;
      this.timer = setInterval(() => this.tick(), TICK_MS);
    } else {
      this.stopTimer();
      this.closeRun();
    }
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private closeRun(): void {
    if (this.runFrom !== null && this.time > this.runFrom) {
      this.closed = merge([...this.closed, { from: this.runFrom, to: this.time }]);
    }
    this.runFrom = null;
  }

  private tick(): void {
    const now = Date.now();
    const elapsed = Math.min(Math.max(0, (now - this.lastTick) / 1000), MAX_TICK_SECONDS);
    this.lastTick = now;
    if (!this.running) return this.syncTimer();
    this.time = Math.min(this.duration, this.time + elapsed);
    this.emit("timeupdate");
    if (this.time >= this.duration) {
      this.stopTimer();
      this.closeRun();
      this.paused = true;
      if (this.autoEnd) this.finish();
      else this.emit("minreached");
    }
  }

  private finish(): void {
    this.ended = true;
    this.paused = true;
    this.emit("ended");
  }
}

function merge(spans: readonly Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.from - b.from);
  const out: Span[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && span.from <= last.to) last.to = Math.max(last.to, span.to);
    else out.push({ ...span });
  }
  return out;
}
