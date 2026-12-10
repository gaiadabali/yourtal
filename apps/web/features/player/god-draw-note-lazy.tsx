"use client";

import dynamic from "next/dynamic";

// The note reads GOD's draw status after a finished watch, and the static-ad player imports
// EarnMoment eagerly: as its own chunk it stays out of every watch route's first load.
export const GodDrawNote = dynamic(() => import("./god-draw-note").then((m) => m.GodDrawNote));
