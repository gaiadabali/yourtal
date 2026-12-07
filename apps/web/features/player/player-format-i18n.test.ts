import { describe, expect, it } from "vitest";
import enExtras from "@/messages/en-AU/playerExtras.json";
import idExtras from "@/messages/id-ID/playerExtras.json";
import { getFormatExtrasTranslator, getFormatPlayerTranslator } from "./player-format-i18n";
import { getPlayerTranslator } from "./player-i18n";

function leaves(node: unknown, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

describe("format-aware player copy", () => {
  it("leaves a video's copy exactly as it was", () => {
    const base = getPlayerTranslator("en-AU");
    const video = getFormatPlayerTranslator("en-AU", "video");
    expect(video("refusal.title")).toBe(base("refusal.title"));
    expect(video("refusal.title")).toBe("This video won't earn points");
  });

  it("words an image and an audio clip for what they are", () => {
    expect(getFormatPlayerTranslator("en-AU", "image")("refusal.title")).toBe(
      "This image won't earn points",
    );
    expect(getFormatPlayerTranslator("en-AU", "audio")("refusal.watchAnyway")).toBe(
      "Listen without earning",
    );
    expect(getFormatExtrasTranslator("en-AU", "audio")("quizRetry.watchAgain")).toBe(
      "Listen again",
    );
    expect(getFormatExtrasTranslator("id-ID", "image")("quizRetry.watchAgain")).toBe("Lihat lagi");
  });

  it("falls back to the base catalogue for a key with no twin", () => {
    expect(getFormatPlayerTranslator("en-AU", "audio")("refusal.reasons.paused")).toBe(
      "Rewards are paused right now.",
    );
    expect(getFormatExtrasTranslator("en-AU", "image")("quizRetry.tryAgain")).toBe(
      "Try the questions again",
    );
  });

  it("keeps the 'minutes and seconds' sentence working for audio", () => {
    const t = getFormatPlayerTranslator("en-AU", "audio");
    expect(t("errors.notFullyWatched", { minutes: 1, seconds: 5 })).toMatch(
      /1 minute 5 seconds of this audio/,
    );
    expect(t("errors.notFullyWatched", { minutes: 0, seconds: 20 })).toMatch(
      /20 seconds of this audio/,
    );
  });

  it("has no twin that says video, in either language, and the same keys in both", () => {
    for (const catalogue of [enExtras, idExtras]) {
      for (const [key, text] of leaves(catalogue.byFormat)) {
        expect(text, key).not.toMatch(/\bvideo\b|\bmenonton\b|\bwatch(ed|ing)?\b|\btonton/i);
      }
    }
    expect(leaves(enExtras.byFormat).map(([k]) => k)).toEqual(
      leaves(idExtras.byFormat).map(([k]) => k),
    );
    expect(leaves(enExtras.byFormat.image).map(([k]) => k)).toEqual(
      leaves(enExtras.byFormat.audio).map(([k]) => k),
    );
  });

  it("only twins keys that exist in the base catalogues", () => {
    const player = getPlayerTranslator("en-AU");
    const extras = getFormatExtrasTranslator("en-AU", "video");
    for (const [key] of leaves(enExtras.byFormat.image)) {
      const base = key.startsWith("quizRetry.")
        ? extras(key)
        : player(key, { points: "x", time: "y", minutes: 1, seconds: 1 });
      expect(base, key).not.toMatch(/^(playerExtras|player)\./);
    }
  });
});
