import type { ProfileLevelService } from "../profile/profile-level.service";
import type { ParticipationRepository } from "../participation/persistence/participation.repository";
import type { SessionExtrasRepository } from "./persistence/session-extras.repository";

/**
 * The three collaborators the watch controller gained for profile levels and
 * code channels, as unit-test stand-ins: no uplift, an online-only campaign,
 * and session extras kept in memory.
 */
export function watchExtrasStubs(
  upliftBps = 0,
): [ProfileLevelService, ParticipationRepository, SessionExtrasRepository] {
  const uplift = new Map<string, number>();
  const levels = {
    levelFor: () => Promise.resolve({ level: upliftBps > 0 ? 2 : 1, upliftBps }),
  } as unknown as ProfileLevelService;
  const participation = {
    campaignChannel: () => Promise.resolve(null),
    openRedemption: () => Promise.resolve(null),
    attachSession: () => Promise.resolve(),
    completeForSession: () => Promise.resolve(),
  } as unknown as ParticipationRepository;
  const extras: SessionExtrasRepository = {
    setUplift: (sessionId, bps) => {
      uplift.set(sessionId, bps);
      return Promise.resolve();
    },
    upliftOf: (sessionId) => Promise.resolve(uplift.get(sessionId) ?? 0),
    markCodeParticipation: () => Promise.resolve(),
    channelOf: () => Promise.resolve("online"),
  };
  return [levels, participation, extras];
}
