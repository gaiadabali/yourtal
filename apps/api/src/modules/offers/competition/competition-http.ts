import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import type { HttpException } from "@nestjs/common";
import type { CompetitionErrorCode } from "@yourtal/contracts/competition/competition";
import { CompetitionError } from "./competition.service";

const MESSAGES: Record<CompetitionErrorCode, [number, string]> = {
  competition_not_found: [404, "No such competition."],
  competitions_not_permitted: [
    403,
    "Competitions need a permit for this business and jurisdiction before they can run.",
  ],
  competition_closed: [409, "This competition has closed."],
  competition_not_open_yet: [409, "This competition is not open yet."],
  competition_already_entered: [409, "You have already entered this competition."],
  competition_not_closed: [409, "The draw runs after the competition closes."],
  competition_already_drawn: [409, "This competition has already been drawn."],
  competition_jurisdiction_region: [409, "Pick a jurisdiction in your business's own region."],
  god_draw_off: [404, "GOD's draw is switched off here."],
  god_draw_already_open: [409, "GOD already has an open draw in this state; draw it first."],
};

function toHttp(code: CompetitionErrorCode): HttpException {
  const [status, message] = MESSAGES[code];
  if (status === 404) return new NotFoundException({ code, message });
  if (status === 403) return new ForbiddenException({ code, message });
  return new ConflictException({ code, message });
}

/** Runs a use case and maps its refusals to HTTP; anything else is a 500. */
export async function toCompetitionHttp<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof CompetitionError) throw toHttp(error.code);
    throw error;
  }
}
