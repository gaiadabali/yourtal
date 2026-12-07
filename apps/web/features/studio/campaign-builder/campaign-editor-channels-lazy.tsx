"use client";

import dynamic from "next/dynamic";
import type { AudienceQuery, NewCodeBatch } from "./campaign-channel-actions";
import {
  createCodeBatchAction,
  exportCodeBatchAction,
  fetchAudienceEstimateAction,
  listCodeBatchesAction,
} from "./campaign-channel-actions";
import type { CampaignEditorProfileTargetingProps } from "./campaign-editor-profile-targeting";

const ProfileTargeting = dynamic(() =>
  import("./campaign-editor-profile-targeting").then((m) => m.CampaignEditorProfileTargeting),
);
const Participation = dynamic(() =>
  import("./campaign-editor-participation").then((m) => m.CampaignEditorParticipation),
);
const CodesPanel = dynamic(() =>
  import("./participation-codes-panel").then((m) => m.ParticipationCodesPanel),
);

/** Deeper-profile picks and their audience estimate, split out of the editor's first load. */
export function LazyProfileTargeting({
  businessId,
  isLiveMode,
  ...props
}: Omit<CampaignEditorProfileTargetingProps, "fetchEstimate"> & {
  businessId: string;
  isLiveMode: boolean;
}) {
  return (
    <ProfileTargeting
      {...props}
      {...(isLiveMode
        ? {
            fetchEstimate: (query: AudienceQuery) => fetchAudienceEstimateAction(businessId, query),
          }
        : {})}
    />
  );
}

/** The channel select and, in live mode, the code batches for an off-line channel. */
export function LazyParticipation({
  businessId,
  campaignId,
  isLiveMode,
  channel,
  onChange,
  disabled,
  codesReadOnly,
}: {
  businessId: string;
  campaignId: string;
  isLiveMode: boolean;
  channel: string;
  onChange: (channel: string) => void;
  disabled: boolean;
  /** Codes can be made while a campaign runs, so this follows the role, not the draft's state. */
  codesReadOnly: boolean;
}) {
  return (
    <Participation channel={channel} onChange={onChange} disabled={disabled}>
      {isLiveMode ? (
        <CodesPanel
          defaultChannel={channel}
          readOnly={codesReadOnly}
          actions={{
            list: () => listCodeBatchesAction(businessId, campaignId),
            create: (batch: NewCodeBatch, key) =>
              createCodeBatchAction(businessId, campaignId, batch, key),
            exportBatch: (batchId) => exportCodeBatchAction(businessId, campaignId, batchId),
          }}
        />
      ) : null}
    </Participation>
  );
}
