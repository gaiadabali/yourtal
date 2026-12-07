import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageViewClock } from "./image-view-clock";

function ranges(clock: ImageViewClock): [number, number][] {
  const { played } = clock;
  return Array.from({ length: played.length }, (_, i) => [played.start(i), played.end(i)]);
}

describe("ImageViewClock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts paused at zero with nothing played", () => {
    const clock = new ImageViewClock(8);
    expect(clock.paused).toBe(true);
    expect(clock.currentTime).toBe(0);
    expect(clock.duration).toBe(8);
    expect(ranges(clock)).toEqual([]);
  });

  it("accrues real seconds only, never faster than the wall clock", async () => {
    const clock = new ImageViewClock(8);
    await clock.play();
    vi.advanceTimersByTime(3_000);
    expect(clock.currentTime).toBeGreaterThan(2.5);
    expect(clock.currentTime).toBeLessThanOrEqual(3);
    expect(ranges(clock)).toEqual([[0, clock.currentTime]]);
  });

  it("credits at most a second for a tick that arrives very late", async () => {
    const clock = new ImageViewClock(30);
    await clock.play();
    // A slept laptop: the wall clock jumps, the timer fires once.
    vi.setSystemTime(Date.now() + 120_000);
    vi.advanceTimersByTime(250);
    expect(clock.currentTime).toBeLessThanOrEqual(1);
  });

  it("stops accruing while paused and picks up where it left off", async () => {
    const clock = new ImageViewClock(8);
    await clock.play();
    vi.advanceTimersByTime(2_000);
    clock.pause();
    const paused = clock.currentTime;
    vi.advanceTimersByTime(10_000);
    expect(clock.currentTime).toBe(paused);
    expect(clock.paused).toBe(true);
    await clock.play();
    vi.advanceTimersByTime(1_000);
    expect(clock.currentTime).toBeGreaterThan(paused);
  });

  it("holds time while the image is off screen or the tab is hidden", async () => {
    let visible = true;
    const clock = new ImageViewClock(8, { isTabVisible: () => visible });
    await clock.play();
    vi.advanceTimersByTime(1_000);
    clock.setOnScreen(false);
    const held = clock.currentTime;
    vi.advanceTimersByTime(5_000);
    expect(clock.currentTime).toBe(held);

    clock.setOnScreen(true);
    visible = false;
    clock.refresh();
    vi.advanceTimersByTime(5_000);
    expect(clock.currentTime).toBe(held);

    visible = true;
    clock.refresh();
    vi.advanceTimersByTime(1_000);
    expect(clock.currentTime).toBeGreaterThan(held);
  });

  it("fires timeupdate while running and ended exactly once at the minimum", async () => {
    const clock = new ImageViewClock(3);
    const timeupdate = vi.fn();
    const ended = vi.fn();
    clock.addEventListener("timeupdate", timeupdate);
    clock.addEventListener("ended", ended);
    await clock.play();
    vi.advanceTimersByTime(10_000);
    expect(timeupdate).toHaveBeenCalled();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(clock.ended).toBe(true);
    expect(clock.currentTime).toBe(3);
    expect(ranges(clock)).toEqual([[0, 3]]);
    await clock.play();
    vi.advanceTimersByTime(5_000);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("with autoEnd off, signals the minimum and ends only when told to", async () => {
    const clock = new ImageViewClock(2, { autoEnd: false });
    const ended = vi.fn();
    const reached = vi.fn();
    clock.addEventListener("ended", ended);
    clock.addEventListener("minreached", reached);
    clock.end();
    expect(ended).not.toHaveBeenCalled();
    await clock.play();
    vi.advanceTimersByTime(5_000);
    expect(reached).toHaveBeenCalledTimes(1);
    expect(clock.reachedMinimum).toBe(true);
    expect(clock.ended).toBe(false);
    clock.end();
    clock.end();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(clock.ended).toBe(true);
  });

  it("merges a pause and resume into one played range, and a seek into a new one", async () => {
    const clock = new ImageViewClock(20);
    await clock.play();
    vi.advanceTimersByTime(2_000);
    clock.pause();
    await clock.play();
    vi.advanceTimersByTime(2_000);
    const [first] = ranges(clock);
    expect(ranges(clock)).toHaveLength(1);
    expect(first?.[0]).toBe(0);

    clock.currentTime = 10;
    vi.advanceTimersByTime(1_000);
    const all = ranges(clock);
    expect(all).toHaveLength(2);
    expect(all[1]?.[0]).toBe(10);
  });

  it("a seek alone earns nothing", () => {
    const clock = new ImageViewClock(20);
    const seeked = vi.fn();
    clock.addEventListener("seeked", seeked);
    clock.currentTime = 15;
    expect(seeked).toHaveBeenCalledTimes(1);
    expect(ranges(clock)).toEqual([]);
  });

  it("load() clears everything, as a reload empties a media element", async () => {
    const clock = new ImageViewClock(8);
    const emptied = vi.fn();
    clock.addEventListener("emptied", emptied);
    await clock.play();
    vi.advanceTimersByTime(2_000);
    clock.load();
    expect(emptied).toHaveBeenCalledTimes(1);
    expect(clock.currentTime).toBe(0);
    expect(ranges(clock)).toEqual([]);
    expect(clock.paused).toBe(true);
    vi.advanceTimersByTime(5_000);
    expect(clock.currentTime).toBe(0);
  });
});
