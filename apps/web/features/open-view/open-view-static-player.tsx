"use client";

import { useEffect, useRef, useState } from "react";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import { AudioStage } from "@/features/player/audio-stage";
import type { SupportedLocale } from "@/features/player/player-i18n";
import { buildOpenViewSignupHref } from "./open-view-signup-href";
import { OpenViewForegoneRewardBanner } from "./open-view-foregone-reward-banner";
import { OpenViewSignupPrompt } from "./open-view-signup-prompt";
import { reportOpenViewProgress } from "./open-view-session-client";
import type { OpenViewCopy } from "./open-view-copy";

/** Same cadence the video's open view and the rewarded flow report on. */
const REPORT_EVERY_SECONDS = 4;

export interface OpenViewStaticPlayerProps {
  format: Exclude<AdFormat, "video">;
  campaignId: string;
  title: string;
  posterUrl: string;
  /** The file itself, signed for this anonymous session. */
  src: string;
  altText: string | null;
  transcript: string | null;
  /** An image's minimum view time, or an audio clip's length. */
  durationSeconds: number;
  imageWidth?: number | null | undefined;
  imageHeight?: number | null | undefined;
  sessionId: string;
  copy: OpenViewCopy;
  locale: SupportedLocale;
}

/**
 * Open Viewing for an image or an audio clip: the same anonymous, reward-free session as a
 * video, with no claim anywhere on the page. An image shows its alt text and counts real time on
 * screen; an audio clip plays on a native `<audio>` and always offers its transcript.
 */
export function OpenViewStaticPlayer({
  format,
  campaignId,
  title,
  posterUrl,
  src,
  altText,
  transcript,
  durationSeconds,
  imageWidth,
  imageHeight,
  sessionId,
  copy,
  locale,
}: OpenViewStaticPlayerProps) {
  const [finished, setFinished] = useState(false);
  const reported = useRef(0);
  const signupHref = buildOpenViewSignupHref(campaignId);
  const report = (to: number) => {
    if (to > reported.current) {
      reportOpenViewProgress(sessionId, campaignId, reported.current, to);
      reported.current = to;
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {format === "image" ? (
        <ImageView
          src={src}
          alt={altText?.trim() || title}
          width={imageWidth}
          height={imageHeight}
          durationSeconds={durationSeconds}
          onSeconds={(seconds) => {
            if (seconds % REPORT_EVERY_SECONDS === 0 || seconds >= durationSeconds) report(seconds);
          }}
          onDone={() => setFinished(true)}
        />
      ) : (
        <AudioClip
          src={src}
          title={title}
          posterUrl={posterUrl}
          transcript={transcript}
          locale={locale}
          onSeconds={report}
          onDone={() => setFinished(true)}
        />
      )}

      <OpenViewForegoneRewardBanner
        eyebrow={copy.eyebrow}
        notice={copy.foregoneRewardNotice}
        signupHref={signupHref}
        signupLinkLabel={copy.signupLinkLabel}
      />

      {finished ? (
        <OpenViewSignupPrompt
          heading={copy.finishedHeading}
          body={copy.finishedBody}
          signupHref={signupHref}
          signupCta={copy.signupCta}
        />
      ) : null}
    </div>
  );
}

function ImageView({
  src,
  alt,
  width,
  height,
  durationSeconds,
  onSeconds,
  onDone,
}: {
  src: string;
  alt: string;
  width?: number | null | undefined;
  height?: number | null | undefined;
  durationSeconds: number;
  onSeconds: (seconds: number) => void;
  onDone: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const sized = typeof width === "number" && typeof height === "number";
  // Real seconds with the picture loaded and the tab in view, like the rewarded view's clock.
  useEffect(() => {
    if (!loaded) return;
    let seconds = 0;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      seconds += 1;
      onSeconds(seconds);
      if (seconds >= durationSeconds) {
        window.clearInterval(id);
        onDone();
      }
    }, 1000);
    return () => window.clearInterval(id);
    // The callbacks only set state or write a ref: re-subscribing on them would restart the count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, durationSeconds]);

  return (
    <div
      className="relative mx-auto w-full overflow-hidden rounded-lg bg-fg"
      style={{
        ...(sized
          ? { aspectRatio: `${String(width)} / ${String(height)}`, maxWidth: width }
          : { aspectRatio: "16 / 9" }),
        maxHeight: "70vh",
      }}
    >
      <img
        src={src}
        alt={alt}
        {...(sized ? { width, height } : {})}
        decoding="async"
        className="h-full w-full object-contain"
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}

function AudioClip({
  src,
  title,
  posterUrl,
  transcript,
  locale,
  onSeconds,
  onDone,
}: {
  src: string;
  title: string;
  posterUrl: string;
  transcript: string | null;
  locale: SupportedLocale;
  onSeconds: (seconds: number) => void;
  onDone: () => void;
}) {
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const audio = mediaRef.current;
    if (audio === null) return;
    let lastSent = 0;
    const tick = () => {
      if (audio.currentTime - lastSent >= REPORT_EVERY_SECONDS) {
        lastSent = audio.currentTime;
        onSeconds(audio.currentTime);
      }
    };
    // Whatever was heard since the last report goes out the moment playback stops.
    const flush = () => onSeconds(audio.currentTime);
    const ended = () => {
      flush();
      onDone();
    };
    audio.addEventListener("timeupdate", tick);
    audio.addEventListener("pause", flush);
    audio.addEventListener("ended", ended);
    return () => {
      audio.removeEventListener("timeupdate", tick);
      audio.removeEventListener("pause", flush);
      audio.removeEventListener("ended", ended);
    };
    // The callbacks only write a ref and set state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <AudioStage
      mediaRef={mediaRef}
      src={src}
      title={title}
      coverUrl={posterUrl}
      transcript={transcript}
      controls
      showListenHint={false}
      onEnded={() => undefined}
      onBeforeRetry={() => undefined}
      locale={locale}
    />
  );
}
