"use client";

import type { MyProfile } from "@yourtal/contracts/profile/api";
import { setOccupationAction, setSourceAction } from "./me-levels-actions";
import { MeLevelsSection } from "./me-levels-section";

const actions = { setOccupation: setOccupationAction, setSource: setSourceAction };

/** The section with the real Server Actions bound; kept in the lazy chunk so /me's first load does not carry their stubs. */
export function MeLevelsBound({ initialProfile }: { initialProfile: MyProfile }) {
  return <MeLevelsSection initialProfile={initialProfile} actions={actions} />;
}
