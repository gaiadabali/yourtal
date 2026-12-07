"use client";

import dynamic from "next/dynamic";
import { VIDEO_BOX_CLASS, LANDSCAPE_BOX_STYLE } from "@/features/player/video-box";

// Image and audio are the rarer case: Open Viewing's video route keeps its first load as it was.
export const OpenViewStaticPlayer = dynamic(
  () => import("./open-view-static-player").then((m) => m.OpenViewStaticPlayer),
  { loading: () => <div className={VIDEO_BOX_CLASS} style={LANDSCAPE_BOX_STYLE} /> },
);
