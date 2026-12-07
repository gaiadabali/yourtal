import type { ReactNode } from "react";
import { VIDEO_BOX_CLASS } from "./video-box";

/**
 * The video box. A landscape one is only ~220px tall on a phone, which is why a
 * question sits under it there. Its shape comes from `videoBoxStyle` (the
 * campaign's own aspect), never from this class.
 */
export const PLAYER_BOX_CLASS = VIDEO_BOX_CLASS;

/**
 * The video box and its question as one unit: the question covers the box from
 * `sm` up and sits under it below that (see `CheckpointOverlay`). Shared with
 * the rendered-layout lab page so the browser test measures the real classes.
 */
export function CheckpointStage({ children }: { children: ReactNode }) {
  return <div className="relative flex flex-col gap-2">{children}</div>;
}
