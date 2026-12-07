"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Button } from "@yourtal/ui/button";
import { ImageViewClock } from "./image-view-clock";
import { getPlayerExtrasTranslator } from "./player-extras-i18n";
import { getPlayerTranslator, type SupportedLocale } from "./player-i18n";

export interface ImageStageProps {
  /** The reward hook's media ref: the clock stands in for the `<video>` it expects. */
  mediaRef: RefObject<HTMLVideoElement | null>;
  src: string;
  alt: string;
  width?: number | undefined;
  height?: number | undefined;
  /** The campaign's minimum view time, in seconds. */
  minViewSeconds: number;
  /** Counting runs only while the session is `watching`. */
  watching: boolean;
  /** Called after the clock is told the view is over; starts the end quiz. */
  onContinue: () => void;
  /** Called before a failed image reloads, so seconds already viewed are kept. */
  onBeforeRetry: () => void;
  locale: SupportedLocale;
  /** Start overlay, refusal panel and the like, drawn over the picture. */
  children?: ReactNode;
}

/** Whole seconds shown to a screen reader only every few seconds, so the countdown is not read out every tick. */
const ANNOUNCE_EVERY_SECONDS = 5;

/**
 * An image ad and its view clock. The clock is attached to the hook's media
 * ref in a layout effect, which runs before the parent's effects read the ref.
 */
export function ImageStage({
  mediaRef,
  src,
  alt,
  width,
  height,
  minViewSeconds,
  watching,
  onContinue,
  onBeforeRetry,
  locale,
  children,
}: ImageStageProps) {
  const t = getPlayerTranslator(locale);
  const tx = getPlayerExtrasTranslator(locale);
  const [clock] = useState(() => new ImageViewClock(minViewSeconds, { autoEnd: false }));
  const boxRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [reached, setReached] = useState(false);
  const [ended, setEnded] = useState(false);
  const loaded = loadedSrc === src && !failed;

  useLayoutEffect(() => {
    mediaRef.current = clock as unknown as HTMLVideoElement;
    return () => {
      clock.dispose();
      if (mediaRef.current === (clock as unknown)) mediaRef.current = null;
    };
  }, [clock, mediaRef]);

  useEffect(() => {
    const sync = () => {
      setElapsed(Math.floor(clock.currentTime));
      setReached(clock.reachedMinimum);
      setEnded(clock.ended);
    };
    const events = ["timeupdate", "minreached", "ended", "seeked", "emptied"];
    for (const type of events) clock.addEventListener(type, sync);
    return () => {
      for (const type of events) clock.removeEventListener(type, sync);
    };
  }, [clock]);

  // The picture may already be cached when this mounts, and then `onLoad` never fires.
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete === true && img.naturalWidth > 0) setLoadedSrc(src);
  }, [src, attempt]);

  // Time counts while the picture is up, the session is live and the viewer is looking at the page.
  useEffect(() => {
    if (!watching || !loaded) return;
    void clock.play();
    const onVisible = () => {
      clock.refresh();
      if (!document.hidden) void clock.play();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [clock, watching, loaded]);

  useEffect(() => {
    const box = boxRef.current;
    if (box === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => clock.setOnScreen(entry?.isIntersecting ?? true),
      { threshold: 0.5 },
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, [clock]);

  const retry = useCallback(() => {
    onBeforeRetry();
    clock.load();
    setFailed(false);
    setAttempt((n) => n + 1);
  }, [clock, onBeforeRetry]);

  const remaining = Math.max(0, minViewSeconds - elapsed);
  const announced = reached
    ? tx("staticAd.readyToContinue")
    : tx("staticAd.keepViewing", {
        seconds: Math.ceil(remaining / ANNOUNCE_EVERY_SECONDS) * ANNOUNCE_EVERY_SECONDS,
      });
  const sized = width !== undefined && height !== undefined;

  return (
    <>
      <div
        ref={boxRef}
        className="relative mx-auto w-full overflow-hidden rounded-lg bg-fg"
        style={{
          ...(sized
            ? { aspectRatio: `${String(width)} / ${String(height)}`, maxWidth: width }
            : { aspectRatio: "16 / 9" }),
          maxHeight: "70vh",
        }}
      >
        {/* Not upscaled past its own size (maxWidth above); object-contain keeps the whole picture. */}
        <img
          key={attempt}
          ref={imgRef}
          src={src}
          alt={alt}
          {...(sized ? { width, height } : {})}
          sizes="(min-width: 768px) 768px, 100vw"
          decoding="async"
          className="h-full w-full object-contain"
          onLoad={() => setLoadedSrc(src)}
          onError={() => setFailed(true)}
        />
        {children}
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-fg/70 p-4 text-center text-canvas">
            <p role="alert" className="text-sm font-sans">
              {tx("staticAd.imageFailed")}
            </p>
            <Button type="button" size="sm" onClick={retry}>
              {t("errors.retry")}
            </Button>
          </div>
        ) : null}
      </div>
      {watching ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p
            role="timer"
            aria-live="polite"
            aria-atomic="true"
            className="text-sm font-sans text-fg-muted"
          >
            <span aria-hidden="true">
              {reached
                ? tx("staticAd.readyToContinue")
                : tx("staticAd.keepViewing", { seconds: remaining })}
            </span>
            <span className="sr-only">{announced}</span>
          </p>
          <Button
            type="button"
            disabled={!reached || ended}
            onClick={() => {
              clock.end();
              onContinue();
            }}
          >
            {tx("staticAd.continue")}
          </Button>
        </div>
      ) : null}
    </>
  );
}
