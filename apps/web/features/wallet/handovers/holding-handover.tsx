"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { HandoverMethod } from "@yourtal/contracts/reward/handover-method";
import type {
  ClaimMethod,
  HoldingClaimView,
  WalletHoldingHandover,
} from "@yourtal/contracts/reward/holding-handover";
import { Button } from "@yourtal/ui/button";
import { Notice } from "@yourtal/ui/notice";
import { DemoBadge } from "@/features/shell/demo-badge";
import { claimHoldingAction, confirmReceivedAction } from "./handover-actions";
import { handoverErrorKey, type HandoverAvatar, type HandoverErrorKey } from "./handover-avatar";
import { ClaimSheet, PickupCodeSheet } from "./sheets-lazy";
import { usePickupCode } from "./use-pickup-code";

export interface HoldingHandoverProps {
  holdingId: string;
  title: string;
  /** Whether the holding can still be used; a used or lapsed one offers no new way to get it. */
  usable: boolean;
  handover: WalletHoldingHandover;
  /** The member's own avatar, read once for the page; null when it could not be read. */
  avatar: HandoverAvatar | null;
}

type OpenSheet = HandoverMethod | null;

/** The latest answer from this card's own action, valid only while the server still says what it said then. */
interface Override {
  readonly base: string;
  readonly claim: HoldingClaimView;
}

const baseOf = (claim: HoldingClaimView | null): string => claim?.state ?? "none";

/** A cancelled claim is no claim: the member may start again. */
const liveClaim = (claim: HoldingClaimView | null): HoldingClaimView | null =>
  claim && claim.state !== "cancelled" ? claim : null;

/**
 * What a member can do with a freebie, gift or prize the business hands over (WP3-T4, T5):
 * show a one-time code at the counter, or claim by post or email. Once claimed the card says
 * where it stands in plain words. Rendered only when the API sent `handover` (the switch is on).
 */
export function HoldingHandover({
  holdingId,
  title,
  usable,
  handover,
  avatar,
}: HoldingHandoverProps) {
  const t = useTranslations("handovers");
  const router = useRouter();
  const pickup = usePickupCode(holdingId);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [override, setOverride] = useState<Override | null>(null);
  const [error, setError] = useState<HandoverErrorKey | null>(null);
  const [pending, startTransition] = useTransition();

  const served = liveClaim(handover.claim);
  const claim =
    override && override.base === baseOf(handover.claim) ? liveClaim(override.claim) : served;

  function run(action: () => ReturnType<typeof claimHoldingAction>, onDone: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        setOverride({ base: baseOf(handover.claim), claim: result.value });
        onDone();
        router.refresh();
        return;
      }
      setError(handoverErrorKey(result.code));
      // The server knows better than this card does (already claimed, no longer there).
      if (result.code === "already_claimed" || result.code === "not_found") router.refresh();
    });
  }

  function openFor(method: HandoverMethod) {
    setError(null);
    setSheet(method);
    if (method === "counter") void pickup.request();
  }

  function closeSheet() {
    setSheet(null);
    setError(null);
    pickup.clear();
  }

  const label = (key: string) => t("action.forItem", { action: t(key), title });

  return (
    <div className="flex flex-col gap-2 pt-1">
      {claim ? (
        <div className="flex flex-col items-start gap-1" aria-live="polite">
          <p className="text-body-sm font-semibold text-fg">{t(`status.${claim.state}`)}</p>
          <p className="text-body-sm text-fg-muted">
            {claim.method === "post" ? t("status.byPost") : t("status.byEmail")}
          </p>
          {claim.method === "post" && claim.demoAddress ? <DemoBadge caption="parcel" /> : null}
          {claim.state === "sent" ? (
            <Button
              size="sm"
              loading={pending}
              aria-label={label("gotIt")}
              onClick={() =>
                run(
                  () => confirmReceivedAction(holdingId),
                  () => undefined,
                )
              }
            >
              {t("gotIt")}
            </Button>
          ) : null}
        </div>
      ) : usable ? (
        <div role="group" aria-label={t("waysLabel", { title })} className="flex flex-wrap gap-2">
          {handover.methods.map((method) => (
            <Button
              key={method}
              size="sm"
              variant="secondary"
              aria-label={label(`action.${method}`)}
              onClick={() => openFor(method)}
            >
              {t(`action.${method}`)}
            </Button>
          ))}
        </div>
      ) : null}
      {error && sheet === null ? <Notice tone="danger">{t(`error.${error}`)}</Notice> : null}

      {sheet === "counter" ? (
        <PickupCodeSheet
          title={title}
          view={pickup.view}
          open
          onOpenChange={(open) => (open ? setSheet("counter") : closeSheet())}
          onNewCode={() => void pickup.request()}
        />
      ) : null}
      {(["post", "email"] as const)
        .filter((method) => sheet === method)
        .map((method: ClaimMethod) => (
          <ClaimSheet
            key={method}
            title={title}
            method={method}
            avatar={avatar}
            open={sheet === method}
            onOpenChange={(open) => (open ? setSheet(method) : closeSheet())}
            onConfirm={() =>
              run(
                () => claimHoldingAction(holdingId, method),
                () => setSheet(null),
              )
            }
            pending={pending}
            errorKey={sheet === method ? error : null}
          />
        ))}
    </div>
  );
}
