import { makeSyncTranslator } from "@/i18n/sync-translator";
import enAU from "@/messages/en-AU/demo.json";
import idID from "@/messages/id-ID/demo.json";

/** Synchronous `demo` translator for components that run without a next-intl provider. */
export const getDemoTranslator = makeSyncTranslator("demo", { "en-AU": enAU, "id-ID": idID });
