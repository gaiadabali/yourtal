"use client";

import { CampaignNewPanel } from "@/features/studio/campaign-builder/campaign-new-panel";

/** The picker's handlers are functions, so a server page cannot pass them: this leaf does. */
export function LabFormatPicker() {
  return <CampaignNewPanel onCreate={() => undefined} onCancel={() => undefined} />;
}
