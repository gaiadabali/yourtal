"use client";

import dynamic from "next/dynamic";

// Only loaded once someone clicks "Message avatar": /studio/competitions and /studio/handovers sit
// near the 200 KB first-load gate, so the dialog and its form are their own chunk.
export const AvatarMessageDialog = dynamic(() =>
  import("./avatar-message-dialog").then((m) => m.AvatarMessageDialog),
);
