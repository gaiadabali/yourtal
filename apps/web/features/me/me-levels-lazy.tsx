"use client";

import dynamic from "next/dynamic";
import type { MyProfile } from "@yourtal/contracts/profile/api";
import { setOccupationAction, setSourceAction } from "./me-levels-actions";

const Section = dynamic(() => import("./me-levels-section").then((m) => m.MeLevelsSection));

const actions = { setOccupation: setOccupationAction, setSource: setSourceAction };

// Below the fold on /me, which sits at the 200 KB gate: loaded after the first paint.
export function MeLevelsSection({ initialProfile }: { initialProfile: MyProfile }) {
  return <Section initialProfile={initialProfile} actions={actions} />;
}
