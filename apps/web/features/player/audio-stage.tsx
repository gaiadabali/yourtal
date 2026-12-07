"use client";

import { useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Button } from "@yourtal/ui/button";
import { LANDSCAPE_BOX_STYLE, VIDEO_BOX_CLASS } from "./video-box";
import { getPlayerExtrasTranslator } from "./player-extras-i18n";
import { getPlayerTranslator, type SupportedLocale } from "./player-i18n";

export interface AudioStageProps {
  /** The reward hook's media ref. The hook only uses the HTMLMediaElement API, which `<audio>` shares. */
  mediaRef: RefObject<HTMLVideoElement | null>;
  /** `null` until the session has started: no source loads before the viewer taps start. */
  src: string | null;
  title: string;
  coverUrl: string;
  transcript: string | null | undefined;
  /** Native controls only while the session is `watching`; they would show through a question. */
  controls: boolean;
  /** The "listen to the end" line: not for a session with nothing to continue to. Default true. */
  showListenHint?: boolean;
  onEnded: () => void;
  /** Called before a failed clip reloads, so seconds already heard are kept. */
  onBeforeRetry: () => void;
  locale: SupportedLocale;
  /** Start overlay, refusal panel and the like, drawn over the cover. */
  children?: ReactNode;
}

/**
 * An audio ad on a real `<audio>` element. The viewer taps play (nothing
 * autoplays), and the questions follow once the clip has ended. The
 * transcript is always offered, in a disclosure a keyboard can open.
 */
export function AudioStage({
  mediaRef,
  src,
  title,
  coverUrl,
  transcript,
  controls,
  showListenHint = true,
  onEnded,
  onBeforeRetry,
  locale,
  children,
}: AudioStageProps) {
  const t = getPlayerTranslator(locale);
  const tx = getPlayerExtrasTranslator(locale);
  const [failed, setFailed] = useState(false);
  const text = transcript?.trim() ?? "";

  return (
    <>
      <div className={VIDEO_BOX_CLASS} style={LANDSCAPE_BOX_STYLE}>
        {/* The cover is decoration; the title and transcript carry the meaning. */}
        <img src={coverUrl} alt="" className="h-full w-full object-cover" />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-overlay to-transparent"
        />
        <audio
          ref={mediaRef}
          className="absolute inset-x-2 bottom-2 w-[calc(100%-1rem)]"
          preload="metadata"
          controls={controls}
          aria-label={tx("staticAd.audioLabel", { title })}
          {...(src === null ? {} : { src })}
          onEnded={onEnded}
          onError={() => setFailed(true)}
        />
        {children}
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-fg/70 p-4 text-center text-canvas">
            <p role="alert" className="text-sm font-sans">
              {t("errors.playbackFailed")}
            </p>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setFailed(false);
                onBeforeRetry();
                const audio = mediaRef.current;
                audio?.load();
              }}
            >
              {t("errors.retry")}
            </Button>
          </div>
        ) : null}
      </div>
      {controls && showListenHint ? (
        <p className="text-sm font-sans text-fg-muted">{tx("staticAd.listenToEnd")}</p>
      ) : null}
      <details className="rounded-lg border border-border bg-surface-raised p-4">
        <summary className="cursor-pointer text-sm font-sans font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
          {tx("staticAd.transcript")}
        </summary>
        <p className="mt-2 whitespace-pre-line text-sm font-sans text-fg-muted">
          {text === "" ? tx("staticAd.noTranscript") : text}
        </p>
      </details>
    </>
  );
}
