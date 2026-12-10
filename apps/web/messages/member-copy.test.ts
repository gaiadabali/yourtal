import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Members are shown "Demo", never how it is built. Every member catalogue (all but the studio,
 * staff and merchant ones) must be free of the words below, in both languages.
 */

const LOCALES = ["en-AU", "id-ID"] as const;
const NOT_MEMBER = new Set(["studio", "staff", "merchant"]);
const MESSAGES_DIR = path.dirname(fileURLToPath(import.meta.url));

/** The ticket's words, plus their Indonesian forms (`simulasi`, `palsu`, `mode uji`) so id-ID is held to it too. */
const BANNED = /simulat|simulasi|staging|fake|palsu|test mode|mode uji|mode tes/i;

/**
 * Exact `namespace.key.path` strings allowed to match, with the reason.
 * - The staging banner exists to say "staging"; it only renders where it is switched on.
 * - The review page is the founder's walkthrough of what is simulated, not member UI.
 * - The terms of use say bots "fake" watching: legal text, not reworded here.
 */
const EXCLUDED = new Set([
  "shell.stagingBanner",
  "shell.stagingBannerLabel",
  "review.simulated.heading",
  "public.pages.terms.sections.3.body.0",
]);

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function strings(value: Json, prefix: string): [string, string][] {
  if (typeof value === "string") return [[prefix, value]];
  if (value === null || typeof value !== "object") return [];
  const entries = Array.isArray(value)
    ? value.map((child, index) => [String(index), child] as const)
    : Object.entries(value);
  return entries.flatMap(([key, child]) => strings(child, `${prefix}.${key}`));
}

describe("member catalogues keep the build out of sight", () => {
  for (const locale of LOCALES) {
    const files = readdirSync(path.join(MESSAGES_DIR, locale))
      .filter((name) => name.endsWith(".json"))
      .map((name) => name.slice(0, -".json".length))
      .filter((namespace) => !NOT_MEMBER.has(namespace));

    it(`${locale}: no member string says simulated, staging, fake or test mode`, () => {
      const hits: string[] = [];
      for (const namespace of files) {
        const json = JSON.parse(
          readFileSync(path.join(MESSAGES_DIR, locale, `${namespace}.json`), "utf8"),
        ) as Json;
        for (const [key, text] of strings(json, namespace)) {
          if (BANNED.test(text) && !EXCLUDED.has(key)) hits.push(`${key}: ${text}`);
        }
      }
      expect(hits).toStrictEqual([]);
    });
  }

  it("the member namespace list is not empty, and leaves out the three internal ones", () => {
    const files = readdirSync(path.join(MESSAGES_DIR, "en-AU"));
    expect(files).toContain("demo.json");
    expect(files.filter((name) => NOT_MEMBER.has(name.slice(0, -5)))).toHaveLength(3);
  });
});
