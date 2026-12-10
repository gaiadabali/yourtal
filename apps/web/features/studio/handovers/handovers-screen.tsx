"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { StudioHandover, StudioHandoverTab } from "@yourtal/contracts/reward/holding-handover";
import { EmptyState } from "@yourtal/ui/empty-state";
import { Notice } from "@yourtal/ui/notice";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@yourtal/ui/tabs";
import { HandoverRow } from "./handover-row";

export const HANDOVER_TABS: readonly StudioHandoverTab[] = ["to_send", "sent", "done"];

export interface HandoversScreenProps {
  /** False while REWARD_HANDOVERS is off: a calm line instead of three empty tabs. */
  available: boolean;
  lists: Readonly<Record<StudioHandoverTab, readonly StudioHandover[]>>;
  businessId: string;
  canEdit: boolean;
  /** The API's `messagesAvailable` (AVATAR_MESSAGES and AVATAR_INBOX on): shows "Message avatar". */
  messagesAvailable?: boolean;
}

/** Studio → Handovers: what members claimed by post or email, by stage. Competition prizes are included. */
export function HandoversScreen({
  available,
  lists,
  businessId,
  canEdit,
  messagesAvailable = false,
}: HandoversScreenProps) {
  const t = useTranslations("studioHandovers");
  const [tab, setTab] = useState<StudioHandoverTab>("to_send");

  if (!available) return <Notice tone="info">{t("notAvailable")}</Notice>;

  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as StudioHandoverTab)}>
      <TabsList aria-label={t("tabsLabel")}>
        {HANDOVER_TABS.map((id) => (
          <TabsTrigger key={id} value={id}>
            {t(`tab.${id}`)}
          </TabsTrigger>
        ))}
      </TabsList>
      {HANDOVER_TABS.map((id) => (
        <TabsContent key={id} value={id} className="mt-4">
          {lists[id].length === 0 ? (
            <EmptyState
              title={t(`empty.${id}.title`)}
              description={t(`empty.${id}.body`)}
              headingLevel={2}
            />
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {lists[id].map((handover) => (
                <HandoverRow
                  key={handover.holdingId}
                  handover={handover}
                  businessId={businessId}
                  canEdit={canEdit}
                  messagesAvailable={messagesAvailable}
                />
              ))}
            </ul>
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}
