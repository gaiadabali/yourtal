import { randomInt } from "node:crypto";
import { AVATAR_NAME_PATTERN } from "@yourtal/contracts/avatar/avatar";
import { problemWithName } from "../../spambank/naming/blocklist";
import { ADJECTIVES, ANIMALS } from "../../spambank/naming/words";
import { readsAsRealName } from "./real-names";

/**
 * Avatar names: "<Adjective> <Animal>", such as "Brave Otter", from Spambank's family-safe word
 * lists minus every word that is or contains a real name. The member never types one: they can
 * only ask for another, so no avatar can carry their own name or anyone else's.
 */
export type RandomInt = (maxExclusive: number) => number;

const fitsPattern = (word: string): boolean => /^[a-z]{3,12}$/.test(word);

export const AVATAR_ADJECTIVES: readonly string[] = ADJECTIVES.filter(
  (word) => fitsPattern(word) && !readsAsRealName(word),
);
export const AVATAR_ANIMALS: readonly string[] = ANIMALS.filter(
  (word) => fitsPattern(word) && !readsAsRealName(word),
);

const capitalise = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** The unique key of a name: lower case, no spaces. "Brave Otter 42" → "braveotter42". */
export function avatarNameKey(name: string): string {
  return name.toLowerCase().replaceAll(" ", "");
}

/** Why a pair is refused, or null. Checks the joined form too, so nothing forms across the join. */
export function problemWithAvatarPair(adjective: string, animal: string): string | null {
  if (!AVATAR_ADJECTIVES.includes(adjective) || !AVATAR_ANIMALS.includes(animal)) return "word";
  const joined = `${adjective}${animal}`;
  if (readsAsRealName(joined)) return "real_name";
  const problem = problemWithName(joined, adjective.length);
  if (problem === "blocked" || problem === "reserved") return problem;
  return null;
}

const MAX_DRAWS = 100;

/** One acceptable name; with `suffix`, a number 10-99 is added (the fallback after collisions). */
export function generateAvatarName(options: { suffix?: boolean; random?: RandomInt } = {}): string {
  const random = options.random ?? ((max: number) => randomInt(max));
  for (let draw = 0; draw < MAX_DRAWS; draw += 1) {
    const adjective = AVATAR_ADJECTIVES[random(AVATAR_ADJECTIVES.length)];
    const animal = AVATAR_ANIMALS[random(AVATAR_ANIMALS.length)];
    if (adjective === undefined || animal === undefined) continue;
    if (problemWithAvatarPair(adjective, animal) !== null) continue;
    const number = options.suffix === true ? ` ${String(10 + random(90))}` : "";
    const name = `${capitalise(adjective)} ${capitalise(animal)}${number}`;
    if (AVATAR_NAME_PATTERN.test(name)) return name;
  }
  throw new Error("The avatar name generator could not find an acceptable name.");
}

/** Acceptable plain pairs: the size of the name space before suffixes. */
export function avatarNameSpace(): number {
  let count = 0;
  for (const adjective of AVATAR_ADJECTIVES) {
    for (const animal of AVATAR_ANIMALS) {
      if (problemWithAvatarPair(adjective, animal) === null) count += 1;
    }
  }
  return count;
}
