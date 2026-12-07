import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import enAU from "@/messages/en-AU/playerExtras.json";
import idID from "@/messages/id-ID/playerExtras.json";
import { getPlayerExtrasTranslator } from "./player-extras-i18n";
import { getPlayerTranslator, type SupportedLocale } from "./player-i18n";

/** The shape every player translator has, so a component can take one as a prop. */
export type PlayerT = (key: string, values?: Record<string, string | number | Date>) => string;

const CATALOGUES = { "en-AU": enAU, "id-ID": idID } as const;

function hasKey(locale: SupportedLocale, path: string): boolean {
  let node: unknown = CATALOGUES[locale];
  for (const part of path.split(".")) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, part)) return false;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string";
}

/**
 * The copy for what the viewer is looking at: an image or an audio clip says "image" or "listen",
 * never "video". A key with a `byFormat.<format>` twin in `playerExtras` uses it; every other key
 * (and every video) falls through to the base catalogue, so the twins only hold what differs.
 */
function forFormat(base: PlayerT, locale: SupportedLocale, format: AdFormat): PlayerT {
  if (format === "video") return base;
  const own = getPlayerExtrasTranslator(locale);
  return (key, values) => {
    const twin = `byFormat.${format}.${key}`;
    return hasKey(locale, twin) ? own(twin, values) : base(key, values);
  };
}

/** The `player` catalogue, worded for the format. Only imported from the lazy image/audio player. */
export function getFormatPlayerTranslator(locale: SupportedLocale, format: AdFormat): PlayerT {
  return forFormat(getPlayerTranslator(locale), locale, format);
}

/** The `playerExtras` catalogue (quiz retry, static-ad labels), worded for the format. */
export function getFormatExtrasTranslator(locale: SupportedLocale, format: AdFormat): PlayerT {
  return forFormat(getPlayerExtrasTranslator(locale), locale, format);
}
