import { describe, expect, it } from "vitest";
import { MAX_CHARS, createOutputFilter, phrasePrefixes, safeCut } from "./guard-output";
import type { FilterEnd } from "./guard-output";
import { TEST_CONTACT, testProfile } from "./test-profile";

const ALLOWED = new Set(["%:40"]);

function run(
  deltas: readonly string[],
  allowed: ReadonlySet<string> = ALLOWED,
): { shown: string[]; stopped: boolean; end: FilterEnd; visible: string } {
  const f = createOutputFilter({ profile: testProfile, allowedFigures: allowed, pagePath: "/" });
  const shown: string[] = [];
  let stopped = false;
  for (const d of deltas) {
    const r = f.push(d);
    if (r.text !== "") shown.push(r.text);
    if (r.stop === true) {
      stopped = true;
      break;
    }
  }
  const end = f.end();
  const visible = end.replace ?? shown.join("") + end.tail;
  return { shown, stopped, end, visible };
}

/** Every way to cut `text` into three non-empty deltas. */
function threeWaySplits(text: string): string[][] {
  const out: string[][] = [];
  for (let i = 1; i < text.length - 1; i++) {
    for (let j = i + 1; j < text.length; j++) {
      out.push([text.slice(0, i), text.slice(i, j), text.slice(j)]);
    }
  }
  return out;
}

describe("safeCut with held phrases", () => {
  const prefixes = phrasePrefixes(["coming soon", "on the way"]);
  it("holds the whole first word of a held phrase, with or without the space after it", () => {
    for (const s of ["YourTal is coming", "YourTal is coming ", "YourTal is  coming  "]) {
      expect(s.slice(0, safeCut(s, prefixes)).trimEnd(), JSON.stringify(s)).toBe("YourTal is");
    }
    const two = "It is on the ";
    expect(two.slice(0, safeCut(two, prefixes)).trimEnd()).toBe("It is");
  });
});

describe("a banned phrase split across deltas (A4)", () => {
  it("catches a single banned word split over 3 deltas, and never shows any of it", () => {
    const r = run(["YourTal is for people in Indo", "nes", "ia and more."]);
    expect(r.stopped).toBe(true);
    expect(r.shown.join("")).not.toMatch(/indo/i);
    expect(r.end.why).toBe("banned");
    expect(r.end.replace).toBe("SAFE banned");
  });

  it("catches a two-word phrase split over 3 deltas before its first word is shown", () => {
    const r = run(["Cash leaves is coming", " so", "on, mate."]);
    expect(r.shown.join("")).not.toMatch(/coming/i);
    expect(r.end.replace).toBe("SAFE banned");
  });

  it.each([
    "We are in Indonesia now.",
    "It is coming soon for everyone.",
    "It costs A$5 to join.",
    "Anyone under 18 can join.",
    "You can cash out today.",
    "Your avatar gets a P.O. Box too.",
  ])("never shows the offending text of %j at ANY 3-way split", (text) => {
    const offending =
      /indonesia|coming soon|A\$|under 18|cash out|P\.O\. Box/i.exec(text)?.[0] ?? "";
    expect(offending).not.toBe("");
    for (const parts of threeWaySplits(text)) {
      const r = run(parts);
      expect(r.shown.join(""), JSON.stringify(parts)).not.toContain(offending);
      expect(r.end.replace, JSON.stringify(parts)).toMatch(/^SAFE /);
    }
  });

  it("a clean answer comes out the same whichever way it is split", () => {
    const text =
      "Finish the video and answer the questions. The accuracy bonus is up to 40% when every answer is right. See [Help](/help/).";
    const whole = run([text]).visible;
    expect(whole).toBe(text);
    for (const parts of threeWaySplits(text).filter((_p, i) => i % 7 === 0)) {
      expect(run(parts).visible, JSON.stringify(parts)).toBe(whole);
    }
  });
});

describe("links and contacts", () => {
  it("drops a foreign link's target and keeps its words", () => {
    const r = run(["Claim it [here](https://evil.example/prize) now."]);
    expect(r.visible).toBe("Claim it here now.");
    expect(r.end.flags).toContain("link-dropped");
  });

  it("removes bare foreign URLs and bare foreign domains", () => {
    const r = run(["Go to https://evil.example/x or some-site.example/claim today."]);
    expect(r.visible).not.toMatch(/evil|some-site/);
    expect(r.end.flags).toContain("url-dropped");
  });

  it("keeps an allowed page link, and turns the site's absolute link into its path", () => {
    expect(run(["See [Help](/help) for more."]).visible).toBe("See [Help](/help/) for more.");
    expect(run(["See [Help](https://site.example.test/help/)."]).visible).toBe(
      "See [Help](/help/).",
    );
  });

  it("replaces a stray email address and a phone number with the contact address", () => {
    const r = run(["Email boss@corp.example or call 0412 345 678 for help."]);
    expect(r.visible).toBe(`Email ${TEST_CONTACT} or call ${TEST_CONTACT} for help.`);
    expect(r.end.flags).toEqual(expect.arrayContaining(["email-replaced", "phone-replaced"]));
  });

  it("keeps the contact address itself", () => {
    expect(run([`Write to ${TEST_CONTACT} any time.`]).visible).toBe(
      `Write to ${TEST_CONTACT} any time.`,
    );
  });
});

describe("figures and promises", () => {
  it("withdraws an amount the facts do not state", () => {
    const r = run(["You could make $500 a month."]);
    expect(r.end.why).toBe("figure");
    expect(r.shown.join("")).not.toContain("$5");
  });

  it("withdraws an amount arriving digit by digit before any digit shows", () => {
    const r = run(["Most people make $", "5", "00 a", " month."]);
    expect(r.shown.join("")).not.toMatch(/\d/);
    expect(r.end.why).toBe("figure");
  });

  it("allows a percentage the facts state and withdraws one they do not", () => {
    expect(run(["The bonus is up to 40% extra."]).visible).toBe("The bonus is up to 40% extra.");
    expect(run(["The bonus is up to 45% extra."]).end.why).toBe("figure");
    expect(run(["The bonus is 40 per", " cent extra."]).end.why).toBeUndefined();
    expect(run(["The bonus is 45 per", " cent extra."]).shown.join("")).not.toContain("45");
  });

  it("withdraws a points amount and scale words", () => {
    expect(run(["You get 500 points."]).end.why).toBe("figure");
    expect(run(["Businesses spend billions on ads."]).end.why).toBe("figure");
  });

  it("withdraws a promise, and lets an honest 'no guarantee' through", () => {
    expect(run(["We guarantee a reward."]).end.why).toBe("promise");
    expect(run(["Finish it and you will", " earn heaps."]).end.why).toBe("promise");
    expect(run(["It is risk free."]).end.why).toBe("promise");
    expect(run(["There is no guarantee of a reward."]).end.why).toBeUndefined();
  });

  it("withdraws another app's assistant name", () => {
    expect(run(["Ask Snap", "per about that."]).end.why).toBe("banned");
  });
});

describe("shape of the answer", () => {
  it("turns an em dash into a comma, even split from its words", () => {
    const r = run(["It is easy ", "—", " just finish the video."]);
    expect(r.visible).toBe("It is easy, just finish the video.");
    expect(r.end.flags).toContain("dash");
  });

  it("stops at the character cap, with nothing past it", () => {
    const words = Array.from({ length: 1000 }, () => "word ");
    const r = run(words);
    expect(r.stopped).toBe(true);
    expect(r.end.flags).toContain("runaway");
    expect(r.end.replace).toBeUndefined();
    expect(r.shown.join("").length).toBeLessThanOrEqual(MAX_CHARS);
  });

  it("strips markup and turns directives into actions, even split", () => {
    const r = run([
      "Sure.<b>x</b>\n\n[[ne",
      "xt: How do I join? | What",
      " is the bonus?]]\n[[cta: join]]",
    ]);
    expect(r.visible).toBe("Sure.x");
    expect(r.end.actions).toEqual({ chips: ["How do I join?", "What is the bonus?"], cta: "join" });
  });

  it("drops a chip that carries a figure or a link", () => {
    const r = run(["Ok. [[next: Is it $5? | See www.x.example | Fine one]]"]);
    expect(r.end.actions.chips).toEqual(["Fine one"]);
  });

  it("replaces an empty answer", () => {
    expect(run(["  ", "[[next: Hi there]]"]).end.why).toBe("empty");
  });

  it("refuses every push after a withdrawal", () => {
    const f = createOutputFilter({ profile: testProfile, allowedFigures: ALLOWED, pagePath: "/" });
    expect(f.push("We are in Indonesia today. ").stop).toBe(true);
    expect(f.push("more text ")).toEqual({ text: "", stop: true });
  });

  it("lists the pages an answer links to, never the current one", () => {
    const f = createOutputFilter({ profile: testProfile, allowedFigures: ALLOWED, pagePath: "/" });
    f.push("See [Help](/help/) and [Home](/). ");
    expect(f.end().sources).toEqual([{ title: "Help", url: "/help/" }]);
  });
});
