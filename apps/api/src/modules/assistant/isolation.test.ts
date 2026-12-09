import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ASSISTANT_BRANDS } from "@yourtal/contracts/assistant/chat";
import { assistantEnvShape } from "../../config/assistant-config";
import { yortiProfile } from "./brands/yorti/profile";

/**
 * Static checks on the module's own files (plan A8, A10, hard rules 2 and 3): YORTI shares no code path, prompt,
 * fact, referer or env name with the other GOD app's assistant, holds no member data and never reaches the
 * database. Shipped files are checked strictly; test files only for the other app's names and addresses.
 */

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const apiSrc = path.resolve(moduleDir, "../..");
const repoRoot = path.resolve(apiSrc, "../../..");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

const files = walk(moduleDir).filter((f) => f.endsWith(".ts"));
const shipped = files.filter((f) => !f.endsWith(".test.ts") && !f.endsWith("test-profile.ts"));
const read = (f: string): string => readFileSync(f, "utf8");
const rel = (f: string): string => path.relative(moduleDir, f).replace(/\\/g, "/");
/** The module's shipped files plus its config and env example: everything the assistant reads or runs. */
const config = [path.join(apiSrc, "config/assistant-config.ts")];
const envExample = path.join(repoRoot, ".env.example");

/** The other app's identifiers. Spelled in pieces so this file does not trip its own check. */
const OTHER = ["snap" + "-assistant", "snap" + "apps.gaiada.com", "snap" + "app.gaiada.com"];

describe("isolation", () => {
  it("finds the module's files", () => {
    expect(shipped.map(rel)).toEqual(expect.arrayContaining(["mount.ts", "core/handler.ts"]));
  });

  it("imports no database, cache or other app module", () => {
    // node:fs only for report-cli.ts, which reads a log file named on the command line.
    const allowedBare = new Set([
      "fastify",
      "node:crypto",
      "node:fs",
      "@yourtal/contracts/assistant/chat",
    ]);
    for (const f of shipped) {
      for (const m of read(f).matchAll(/from\s+"([^"]+)"/g)) {
        const spec = m[1] ?? "";
        if (spec.startsWith(".")) {
          const target = path.resolve(path.dirname(f), spec);
          const inside = target.startsWith(moduleDir);
          const isConfig = target === path.join(apiSrc, "config/assistant-config");
          expect(inside || isConfig, `${rel(f)} imports ${spec}`).toBe(true);
        } else {
          expect(allowedBare.has(spec), `${rel(f)} imports ${spec}`).toBe(true);
        }
      }
      // No dynamic import or require either (comments may name what is not used).
      expect(read(f), rel(f)).not.toMatch(/\bimport\(|\brequire\(/);
    }
  });

  it("reads no environment itself: the config is passed in", () => {
    for (const f of shipped) expect(read(f), rel(f)).not.toMatch(/process\.env/);
  });

  it("reads only YT_ASSISTANT_* names: no unprefixed ASSISTANT_ setting and no shared OpenRouter key", () => {
    const envLike = /(?<![A-Za-z0-9_])ASSISTANT_(?!BRANDS\b|PREFIX\b|CTAS\b|HTTP_ERRORS\b)[A-Z]/;
    const sharedKey = /(?<!YT_ASSISTANT_)OPENROUTER_API_KEY/;
    for (const f of [...shipped, ...config, envExample]) {
      const text = read(f);
      expect(text, f).not.toMatch(envLike);
      expect(text, f).not.toMatch(sharedKey);
    }
    for (const name of Object.keys(assistantEnvShape))
      expect(name).toMatch(/^YT_ASSISTANT_[A-Z_]+$/);
  });

  it("never names the other app's assistant, address or mascot outside the guard's own list", () => {
    for (const f of [...files, ...config]) {
      const text = read(f).toLowerCase();
      for (const o of OTHER) expect(text, rel(f)).not.toContain(o);
    }
    for (const f of shipped) {
      if (rel(f) === "core/output-rules.ts") continue;
      expect(read(f), rel(f)).not.toMatch(/snap/i);
    }
  });

  it("has a closed brand list, no brand parameter in a route, and YourTal's own referer", () => {
    expect(ASSISTANT_BRANDS).toEqual(["yorti"]);
    expect(read(path.join(moduleDir, "mount.ts"))).not.toMatch(/["'`][^"'`]*\/:/);
    expect(yortiProfile.referer).toBe("https://yourtal.gaiada.com");
    expect(yortiProfile.appTitle).toBe("YourTal");
    expect(read(path.join(moduleDir, "core/llm.ts"))).not.toMatch(/gaiada|yourtal/i);
  });
});
