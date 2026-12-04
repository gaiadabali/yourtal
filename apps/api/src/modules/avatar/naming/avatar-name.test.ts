import { describe, expect, it } from "vitest";
import { AVATAR_NAME_PATTERN } from "@yourtal/contracts/avatar/avatar";
import {
  AVATAR_ADJECTIVES,
  AVATAR_ANIMALS,
  avatarNameKey,
  avatarNameSpace,
  generateAvatarName,
  problemWithAvatarPair,
} from "./avatar-name";
import { REAL_NAMES, readsAsRealName } from "./real-names";

/** A fixed sequence, so a test can say which words are drawn. */
function sequence(...values: number[]) {
  let at = 0;
  return () => values[at++ % values.length] ?? 0;
}

describe("avatar word lists", () => {
  it("hold no word that is, or contains, a real name", () => {
    for (const word of [...AVATAR_ADJECTIVES, ...AVATAR_ANIMALS]) {
      expect(readsAsRealName(word), word).toBe(false);
    }
  });

  it("drop the name-like words Spambank's lists carry", () => {
    for (const word of ["amber", "hazel", "sandy", "rusty", "dandy", "candid"]) {
      expect(AVATAR_ADJECTIVES).not.toContain(word);
    }
    for (const word of ["robin", "wren", "drake", "raven", "phoenix", "griffin"]) {
      expect(AVATAR_ANIMALS).not.toContain(word);
    }
  });

  it("leave a name space of tens of thousands of pairs", () => {
    expect(avatarNameSpace()).toBeGreaterThan(20_000);
  });
});

describe("generateAvatarName", () => {
  it("makes two capitalised words that match the contract", () => {
    for (let i = 0; i < 500; i += 1) {
      const name = generateAvatarName();
      expect(name).toMatch(AVATAR_NAME_PATTERN);
      expect(name.split(" ")).toHaveLength(2);
    }
  });

  it("adds a two-digit number when asked", () => {
    for (let i = 0; i < 100; i += 1) {
      expect(generateAvatarName({ suffix: true })).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ [1-9][0-9]$/);
    }
  });

  it("never issues a real name, even inside the joined pair", () => {
    for (let i = 0; i < 2000; i += 1) {
      const key = avatarNameKey(generateAvatarName());
      for (const real of REAL_NAMES.filter((name) => name.length >= 4)) {
        expect(key.includes(real), `${key} contains ${real}`).toBe(false);
      }
    }
  });

  it("draws again past a refused pair", () => {
    const brave = AVATAR_ADJECTIVES.indexOf("brave");
    const otter = AVATAR_ANIMALS.indexOf("otter");
    expect(brave).toBeGreaterThanOrEqual(0);
    expect(otter).toBeGreaterThanOrEqual(0);
    // An out-of-range draw yields no word, then the real draw lands.
    const name = generateAvatarName({ random: sequence(9999, 9999, brave, otter) });
    expect(name).toBe("Brave Otter");
  });
});

describe("problemWithAvatarPair", () => {
  it("refuses words outside the curated lists, such as a typed name", () => {
    expect(problemWithAvatarPair("john", "otter")).toBe("word");
    expect(problemWithAvatarPair("brave", "smith")).toBe("word");
  });

  it("accepts a curated pair", () => {
    expect(problemWithAvatarPair("brave", "otter")).toBeNull();
  });
});

describe("avatarNameKey", () => {
  it("is lower case with no spaces", () => {
    expect(avatarNameKey("Brave Otter 42")).toBe("braveotter42");
  });
});
