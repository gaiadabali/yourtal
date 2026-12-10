"use client";

import dynamic from "next/dynamic";

// Shown only when REWARD_HANDOVERS is on; its own chunk keeps /studio/competitions under the
// 200 KB first-load gate (docs/13b §8).
export const HandoverMethodsField = dynamic(() =>
  import("./handover-methods-field").then((m) => m.HandoverMethodsField),
);
