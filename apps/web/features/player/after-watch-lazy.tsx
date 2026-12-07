"use client";

import dynamic from "next/dynamic";

// Each of these appears only after a tap (a finished, refused or not-earning watch),
// so the video player keeps them out of the watch page's first load.
export const EarnMoment = dynamic(() => import("./earn-moment").then((m) => m.EarnMoment));
export const NotEarningMoment = dynamic(() =>
  import("./earn-moment").then((m) => m.NotEarningMoment),
);
export const IdentityCheckPrompt = dynamic(() =>
  import("./identity-check-prompt").then((m) => m.IdentityCheckPrompt),
);
export const SpendAtBrand = dynamic(() => import("./spend-at-brand").then((m) => m.SpendAtBrand));
export const UpNextCard = dynamic(() => import("./up-next-card").then((m) => m.UpNextCard));
