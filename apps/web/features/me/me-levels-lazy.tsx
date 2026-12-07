"use client";

import dynamic from "next/dynamic";

// Below the fold on /me, which sits at the 200 KB gate: loaded after the first paint.
export const MeLevelsSection = dynamic(() =>
  import("./me-levels-bound").then((m) => m.MeLevelsBound),
);
