import { PARTICIPATION_CHANNELS } from "@yourtal/contracts/participation";
import type { ParticipationChannel } from "@yourtal/contracts/participation";

/**
 * The channel a report is for (how people took part: online, or a code from print, mail, text,
 * an event, sampling or a broadcast), next to its format. Read defensively: a server that does not
 * send one, or one with a channel this build has no words for, gives `undefined` and the report
 * shows without it.
 */
export function reportChannel(report: unknown): ParticipationChannel | undefined {
  if (typeof report !== "object" || report === null) return undefined;
  const value = (report as { channel?: unknown }).channel;
  return PARTICIPATION_CHANNELS.find((channel) => channel === value);
}
