"use client";

import { useMemo, useRef, useState } from "react";
import type { CodeBatch, MyProfile } from "@yourtal/contracts/profile/api";
import { PageContainer } from "@yourtal/ui/page-container";
import { MeLevelsSection } from "@/features/me/me-levels-section";
import type { MeLevelsActions } from "@/features/me/me-levels-section";
import { CampaignEditorParticipation } from "@/features/studio/campaign-builder/campaign-editor-participation";
import { CampaignEditorProfileTargeting } from "@/features/studio/campaign-builder/campaign-editor-profile-targeting";
import { ParticipationCodesPanel } from "@/features/studio/campaign-builder/participation-codes-panel";
import { RedeemForm } from "./redeem-form";
import type { RedeemOutcome } from "./redeem-actions";

/**
 * `/lab/levels/*`: the three new screens with an in-memory stand-in for the API, so the rendered
 * gate can open them at 390 px and 1280 px in both themes without a server behind them.
 */

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main>
      <PageContainer width="narrow">
        <div className="flex flex-col gap-6 py-6">{children}</div>
      </PageContainer>
    </main>
  );
}

const START: MyProfile = {
  eligible: true,
  level: 2,
  upliftBps: 1000,
  levelUpliftBps: { "2": 1000, "3": 2000, "4": 3000 },
  hasInterestsOrDistrict: true,
  inGod: true,
  sources: [
    { source: "occupation", level: 2, enabled: true, codes: ["professionals"], from: ["self"] },
    { source: "spending", level: 3, enabled: false, codes: [], from: [] },
    { source: "inbox", level: 4, enabled: false, codes: [], from: [] },
  ],
};

function recompute(profile: MyProfile): MyProfile {
  const on = (source: string) => profile.sources.find((s) => s.source === source)?.enabled === true;
  const level = !on("occupation") ? 1 : !on("spending") ? 2 : !on("inbox") ? 3 : 4;
  return {
    ...profile,
    level,
    upliftBps: level === 1 ? 0 : profile.levelUpliftBps[String(level) as "2" | "3" | "4"],
  };
}

function startFor(variant: "adult" | "no-god" | "teen"): MyProfile {
  if (variant === "teen") return { ...START, eligible: false, level: 1, upliftBps: 0, sources: [] };
  if (variant === "no-god") {
    return {
      ...START,
      inGod: false,
      level: 1,
      upliftBps: 0,
      sources: START.sources.map((s) => ({ ...s, enabled: false, codes: [] })),
    };
  }
  return START;
}

const HELD: Record<string, string[]> = {
  spending: ["groceries", "travel"],
  inbox: ["travel_deals"],
};

export function ProfileLab({ variant }: { variant: "adult" | "no-god" | "teen" }) {
  const initial = useMemo(() => startFor(variant), [variant]);
  const current = useRef(initial);
  const actions = useMemo<MeLevelsActions>(() => {
    const commit = (next: MyProfile) => {
      current.current = next;
      return { ok: true as const, data: next };
    };
    return {
      setOccupation: async (occupation) => {
        await wait(50);
        return commit({
          ...current.current,
          sources: current.current.sources.map((s) =>
            s.source === "occupation"
              ? { ...s, codes: occupation === null ? [] : [occupation] }
              : s,
          ),
        });
      },
      setSource: async (source, enabled) => {
        await wait(50);
        return commit(
          recompute({
            ...current.current,
            sources: current.current.sources.map((s) =>
              s.source === source
                ? { ...s, enabled, codes: enabled ? (HELD[source] ?? s.codes) : [] }
                : s,
            ),
          }),
        );
      },
    };
  }, []);
  return (
    <Frame>
      <MeLevelsSection initialProfile={initial} actions={actions} key={variant} />
    </Frame>
  );
}

export function RedeemLab() {
  const redeem = async (code: string): Promise<RedeemOutcome> => {
    await wait(50);
    if (code === "ABCDE-23456") {
      return {
        ok: true,
        result: {
          redemptionId: "22222222-2222-4222-8222-222222222222",
          campaignId: "11111111-1111-4111-8111-111111111111",
          channel: "print_code",
          state: "verified",
          sessionId: "33333333-3333-4333-8333-333333333333",
        },
      };
    }
    if (code === "AAAAA-22222") return { ok: false, reason: "code_used" };
    return { ok: false, reason: "invalid_code" };
  };
  return (
    <Frame>
      <h1 className="text-title font-sans text-fg">Enter a code</h1>
      <RedeemForm redeem={redeem} />
    </Frame>
  );
}

const BATCH: CodeBatch = {
  id: "44444444-4444-4444-8444-444444444444",
  channel: "print_code",
  kind: "one_use",
  count: 500,
  label: "Weekend insert",
  createdAt: "2026-12-07T00:00:00.000Z",
  exported: false,
  redemptions: { verified: 12, completed: 7, voided: 1 },
};

export function StudioLab() {
  const [occupations, setOccupations] = useState<string[]>(["sales"]);
  const [spend, setSpend] = useState<string[]>([]);
  const [channel, setChannel] = useState("print_code");
  const batches = useMemo<CodeBatch[]>(() => [BATCH], []);
  return (
    <Frame>
      <h1 className="text-title font-sans text-fg">Targeting</h1>
      <CampaignEditorProfileTargeting
        occupations={occupations}
        spendCategories={spend}
        districts={[]}
        onChange={(patch) => {
          if (patch.targetOccupations) setOccupations(patch.targetOccupations);
          if (patch.targetSpendCategories) setSpend(patch.targetSpendCategories);
        }}
        fetchEstimate={async (query) => {
          await wait(0);
          const picks = query.occupations.length + query.spend.length;
          // Three or more picks is "too small": the reach is withheld, as the server does.
          return picks >= 3
            ? { ok: true, data: { reach: null, belowFloor: true, floor: 10 } }
            : { ok: true, data: { reach: 4800 - picks * 900, belowFloor: false, floor: 10 } };
        }}
      />
      <CampaignEditorParticipation channel={channel} onChange={setChannel}>
        <ParticipationCodesPanel
          defaultChannel={channel}
          actions={{
            list: async () => {
              await wait(0);
              return { ok: true, data: { batches } };
            },
            create: async (batch) => {
              await wait(0);
              return {
                ok: true,
                data: {
                  ...BATCH,
                  id: crypto.randomUUID(),
                  ...batch,
                  channel: batch.channel as CodeBatch["channel"],
                  exported: false,
                },
              };
            },
            exportBatch: async () => {
              await wait(0);
              return {
                ok: true,
                csv: "code,channel,kind,label\n",
                filename: "participation-codes.csv",
              };
            },
          }}
        />
      </CampaignEditorParticipation>
    </Frame>
  );
}
