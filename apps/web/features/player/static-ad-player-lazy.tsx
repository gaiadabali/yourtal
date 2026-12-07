"use client";

import dynamic from "next/dynamic";
import { LANDSCAPE_BOX_STYLE, VIDEO_BOX_CLASS } from "./video-box";

// Image and audio ads are the rare case: their player stays out of the watch page's first load.
export const StaticAdPlayer = dynamic(
  () => import("./static-ad-player").then((m) => m.StaticAdPlayer),
  { loading: () => <div className={VIDEO_BOX_CLASS} style={LANDSCAPE_BOX_STYLE} /> },
);
