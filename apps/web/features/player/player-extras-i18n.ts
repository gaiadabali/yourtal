import { makeSyncTranslator } from "@/i18n/sync-translator";
import enAU from "@/messages/en-AU/playerExtras.json";
import idID from "@/messages/id-ID/playerExtras.json";

/**
 * The image/audio player's and the quiz retry's copy (`staticAd.*`, `quizRetry.*`), kept apart
 * from `player.json` because both catalogues ship to the browser and these parts load lazily.
 */
export const getPlayerExtrasTranslator = makeSyncTranslator("playerExtras", {
  "en-AU": enAU,
  "id-ID": idID,
});
