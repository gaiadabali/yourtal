"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ClaimMethod } from "@yourtal/contracts/reward/holding-handover";
import { Button } from "@yourtal/ui/button";
import { KeyValue } from "@yourtal/ui/key-value";
import { Notice } from "@yourtal/ui/notice";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@yourtal/ui/sheet";
import { DemoBadge } from "@/features/shell/demo-badge";
import type { HandoverAvatar, HandoverErrorKey } from "./handover-avatar";

export interface ClaimSheetProps {
  title: string;
  method: ClaimMethod;
  avatar: HandoverAvatar | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  pending: boolean;
  errorKey: HandoverErrorKey | null;
}

/** Where a member sets up the handle the claim needs: the mailbox for email, the avatar card for a P.O. Box. */
const SET_UP_HREF = { email: "/mail", post: "/me" } as const;

/**
 * Shows exactly what the business will receive before the member claims: the avatar's name and
 * its Spambank email, or its P.O. Box (a demo one carries the Demo badge and the parcel line).
 * Nothing about the member themselves is on this sheet, because the business never gets it.
 */
export function ClaimSheet({
  title,
  method,
  avatar,
  open,
  onOpenChange,
  onConfirm,
  pending,
  errorKey,
}: ClaimSheetProps) {
  const t = useTranslations("handovers");
  const contact = avatar ? (method === "email" ? avatar.email : avatar.poBox) : null;
  const ready = avatar !== null && contact !== null;

  const contactValue = contact ? (
    <span className="flex flex-col items-start gap-1">
      <span className="break-all">{contact.value}</span>
      {contact.simulated ? (
        method === "post" ? (
          <DemoBadge caption="parcel" />
        ) : (
          <DemoBadge />
        )
      ) : null}
    </span>
  ) : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" closeLabel={t("claim.close")}>
        <SheetHeader>
          <SheetTitle>
            {method === "email"
              ? t("claim.titleEmail", { title })
              : t("claim.titlePost", { title })}
          </SheetTitle>
          <SheetDescription>{t("claim.intro")}</SheetDescription>
        </SheetHeader>
        {avatar === null ? <Notice tone="warning">{t("claim.noAvatar")}</Notice> : null}
        {avatar !== null && contact === null ? (
          <Notice
            tone="warning"
            action={
              <Link href={SET_UP_HREF[method]} className="underline">
                {method === "email" ? t("claim.setUpEmail") : t("claim.setUpPoBox")}
              </Link>
            }
          >
            {method === "email" ? t("claim.missingEmail") : t("claim.missingPoBox")}
          </Notice>
        ) : null}
        {ready ? (
          <KeyValue
            layout="stacked"
            items={[
              {
                key: "name",
                label: t("claim.nameLabel"),
                value: <span data-testid="claim-avatar-name">{avatar.name}</span>,
              },
              {
                key: "contact",
                label: method === "email" ? t("claim.emailLabel") : t("claim.poBoxLabel"),
                value: contactValue,
              },
            ]}
          />
        ) : null}
        {errorKey ? <Notice tone="danger">{t(`error.${errorKey}`)}</Notice> : null}
        <SheetFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("claim.cancel")}
          </Button>
          <Button loading={pending} disabled={!ready} onClick={onConfirm}>
            {t("claim.confirm")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
