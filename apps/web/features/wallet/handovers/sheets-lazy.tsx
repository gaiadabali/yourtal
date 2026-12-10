"use client";

import dynamic from "next/dynamic";

// The pickup sheet carries the QR code library and both sheets only show after a tap, so they
// load as their own chunks and stay out of the wallet's first load (200 KB gate, docs/13b §8).
export const PickupCodeSheet = dynamic(() =>
  import("./pickup-code-sheet").then((m) => m.PickupCodeSheet),
);
export const ClaimSheet = dynamic(() => import("./claim-sheet").then((m) => m.ClaimSheet));
