"use client";

import type { DisplayLocale } from "@yourtal/contracts/identity/user-profile";
import { Button } from "@yourtal/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@yourtal/ui/dialog";
import { getAuthPopupTranslator } from "./auth-popup-i18n";

export interface AuthPopupDialogProps {
  closed: boolean;
  locale: DisplayLocale;
  onShow: () => void;
  onCancel: () => void;
}

/** "Continue in the window that opened", with Show and Cancel. Loaded only once a window opens. */
export default function AuthPopupDialog({
  closed,
  locale,
  onShow,
  onCancel,
}: AuthPopupDialogProps) {
  const t = getAuthPopupTranslator(locale);
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onCancel())}>
      <DialogContent hideClose data-testid="auth-popup-dialog">
        <DialogHeader>
          <DialogTitle>{closed ? t("closedTitle") : t("waitingTitle")}</DialogTitle>
          <DialogDescription aria-live="polite">
            {closed ? t("closedBody") : t("waitingBody")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-4 flex flex-wrap gap-2">
          <Button type="button" onClick={onShow}>
            {closed ? t("openAgain") : t("show")}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
