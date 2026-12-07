"use client";

import dynamic from "next/dynamic";

// Connected and linked apps sit low on /me, which is at the 200 KB gate: split out of the first
// load. Must live in a Client Component; a Server Component's dynamic import is not code-split.
export const MeConnectedAppsSection = dynamic(() =>
  import("./me-connected-apps-section").then((m) => m.MeConnectedAppsSection),
);

export const MeLinkedAppsSection = dynamic(() =>
  import("./me-linked-apps-section").then((m) => m.MeLinkedAppsSection),
);
