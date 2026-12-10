"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { AvatarMessageTarget } from "@yourtal/contracts/avatar/avatar-inbox";
import { Button } from "@yourtal/ui/button";
import { AvatarMessageDialog } from "./avatar-message-lazy";

export interface AvatarMessageButtonProps {
  businessId: string;
  target: AvatarMessageTarget;
  /** The avatar's name, as the business already sees it. Never an address. */
  avatarName: string;
  /**
   * The API's `messagesAvailable` flag and the role's edit right. Hidden, not disabled, when false:
   * a switched-off feature should leave no dead control. (The server enforces both either way.)
   */
  available: boolean;
}

/** "Message avatar": opens the shared dialog, which is only fetched on the first click. */
export function AvatarMessageButton({
  businessId,
  target,
  avatarName,
  available,
}: AvatarMessageButtonProps) {
  const t = useTranslations("studioAvatarMessage");
  const [open, setOpen] = useState(false);
  // Once opened it stays mounted, so closing keeps the chunk and the form's own reset runs.
  const [mounted, setMounted] = useState(false);
  if (!available) return null;

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="w-fit"
        aria-label={t("buttonFor", { name: avatarName })}
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
      >
        {t("button")}
      </Button>
      {mounted ? (
        <AvatarMessageDialog
          open={open}
          onOpenChange={setOpen}
          businessId={businessId}
          target={target}
          avatarName={avatarName}
        />
      ) : null}
    </>
  );
}
