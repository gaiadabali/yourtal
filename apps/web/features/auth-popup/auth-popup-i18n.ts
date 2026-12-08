import { makeSyncTranslator } from "@/i18n/sync-translator";
import enAU from "@/messages/en-AU/authPopup.json";
import idID from "@/messages/id-ID/authPopup.json";

/** The sign-in popup's and the app branding's words; synchronous, so the top bar and AuthCard need no provider. */
export const getAuthPopupTranslator = makeSyncTranslator("authPopup", {
  "en-AU": enAU,
  "id-ID": idID,
});
