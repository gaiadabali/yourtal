import type { CreateCompetition } from "@yourtal/contracts/competition/competition";
import type { HandoverMethod } from "@yourtal/contracts/reward/handover-method";

/** The fields a create form can get wrong; each maps to one input. */
export type CompetitionField =
  | "title"
  | "prizeTitle"
  | "prizeDescription"
  | "prizeValidDays"
  | "prizeHandoverMethods"
  | "terms"
  | "opensAt"
  | "closesAt";

const MAX_RUN_MS = 366 * 24 * 60 * 60 * 1000;

export type CompetitionFormResult =
  | { readonly ok: true; readonly body: CreateCompetition }
  | { readonly ok: false; readonly invalid: readonly CompetitionField[] };

/**
 * Mirrors `createCompetitionSchema` so a mistake shows before the round trip (the API validates
 * again). A `datetime-local` value is read in the device's time zone.
 */
export function readCompetitionForm(
  raw: Readonly<Record<string, string>>,
  jurisdiction: string,
  prizeHandoverMethods: readonly HandoverMethod[] = ["counter"],
): CompetitionFormResult {
  const text = (name: string) => (raw[name] ?? "").trim();
  const invalid: CompetitionField[] = [];
  const title = text("title");
  const prizeTitle = text("prizeTitle");
  const prizeDescription = text("prizeDescription");
  const terms = text("terms");
  const days = Number(text("prizeValidDays"));
  const opens = Date.parse(text("opensAt"));
  const closes = Date.parse(text("closesAt"));

  if (title.length < 3 || title.length > 80) invalid.push("title");
  if (prizeTitle.length < 1 || prizeTitle.length > 80) invalid.push("prizeTitle");
  if (prizeDescription.length > 500) invalid.push("prizeDescription");
  if (!Number.isInteger(days) || days < 1 || days > 365) invalid.push("prizeValidDays");
  // A structural check only: the handover schema is zod, and a runtime import would put zod in
  // this route's first load (200 KB gate). The server validates the list again.
  if (
    prizeHandoverMethods.length < 1 ||
    prizeHandoverMethods.length > 3 ||
    new Set(prizeHandoverMethods).size !== prizeHandoverMethods.length
  ) {
    invalid.push("prizeHandoverMethods");
  }
  if (terms.length < 20 || terms.length > 5000) invalid.push("terms");
  if (Number.isNaN(opens)) invalid.push("opensAt");
  if (Number.isNaN(closes) || closes <= opens || closes - opens > MAX_RUN_MS) {
    invalid.push("closesAt");
  }
  if (invalid.length > 0) return { ok: false, invalid };

  return {
    ok: true,
    body: {
      title,
      prizeTitle,
      prizeDescription,
      prizeValidDays: days,
      prizeHandoverMethods: [...prizeHandoverMethods],
      terms,
      opensAt: new Date(opens).toISOString(),
      closesAt: new Date(closes).toISOString(),
      jurisdiction,
    } as CreateCompetition,
  };
}
