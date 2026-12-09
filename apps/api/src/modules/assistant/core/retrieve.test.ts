import { describe, expect, it } from "vitest";
import { createHarness } from "./harness";
import { createRetriever } from "./retrieve";
import { testProfile } from "./test-profile";
import type { ChatRequest, Fact, FactStatus } from "./types";

function fact(id: string, text: string, status: FactStatus, page: string, keywords?: string): Fact {
  return {
    id,
    text,
    status,
    source: "test",
    approvedOn: null,
    page,
    ...(keywords === undefined ? {} : { keywords }),
  };
}

const PAGES: Readonly<Record<string, string>> = {
  "/": "Home",
  "/help/": "Help",
  "/a/": "Alpha",
  "/b/": "Beta",
};

describe("createRetriever: status", () => {
  const facts: Fact[] = [
    fact("live", "Members finish a video and answer questions.", "LIVE", "/", "reward earn"),
    fact("other", "The accuracy bonus applies when every answer is right.", "LIVE", "/help/"),
    fact("unbuilt", "Zebra unicorn wallet payout happens instantly.", "NOT_BUILT", "/", "zebra"),
    fact("held", "Quokka pension claim is open to everyone.", "LEGAL_HOLD", "/help/", "quokka"),
  ];
  const retriever = createRetriever(facts, PAGES);

  it("counts LIVE facts only", () => {
    expect(retriever.size).toBe(2);
  });

  it("never returns a NOT_BUILT fact, even for its exact text and keywords", () => {
    const hits = retriever.search("Zebra unicorn wallet payout happens instantly.");
    expect(hits).toEqual([]);
    expect(retriever.search("zebra").map((h) => h.fact.id)).toEqual([]);
  });

  it("never returns a LEGAL_HOLD fact, even for its exact text and keywords", () => {
    const hits = retriever.search("Quokka pension claim is open to everyone.");
    expect(hits).toEqual([]);
    expect(retriever.search("quokka").map((h) => h.fact.id)).toEqual([]);
  });

  it("returns only LIVE facts for a query that touches every fact", () => {
    const hits = retriever.search("video answer wallet pension zebra quokka bonus", { k: 10 });
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h.fact.status).toBe("LIVE");
  });

  it("returns nothing when no fact is LIVE", () => {
    const none = createRetriever([facts[2] as Fact, facts[3] as Fact], PAGES);
    expect(none.size).toBe(0);
    expect(none.search("zebra unicorn quokka pension")).toEqual([]);
  });
});

describe("createRetriever: matching", () => {
  const facts: Fact[] = [
    fact("video", "Members finish a video and answer questions.", "LIVE", "/", "reward earn"),
    fact("bonus", "The accuracy bonus applies when every answer is right.", "LIVE", "/help/"),
  ];

  it("finds a fact by its keywords", () => {
    const hits = createRetriever(facts, PAGES).search("reward");
    expect(hits.map((h) => h.fact.id)).toEqual(["video"]);
    expect(hits[0]?.score).toBeGreaterThan(0);
  });

  it("finds a fact by its text, with stemming", () => {
    const hits = createRetriever(facts, PAGES).search("answering questions");
    expect(hits[0]?.fact.id).toBe("video");
  });

  it("finds a fact by its page title", () => {
    const hits = createRetriever(facts, PAGES).search("help");
    expect(hits.map((h) => h.fact.id)).toEqual(["bonus"]);
  });

  it("returns nothing for a query with no matching word", () => {
    expect(createRetriever(facts, PAGES).search("zzzz qqqq")).toEqual([]);
    expect(createRetriever(facts, PAGES).search("the and of")).toEqual([]);
  });

  it("finds a fact by a synonym", () => {
    const without = createRetriever(facts, PAGES).search("how do I get paid");
    expect(without).toEqual([]);

    const groups = [{ t: ["paid", "get money"], x: ["reward"] }];
    const withSynonyms = createRetriever(facts, PAGES, groups);
    expect(withSynonyms.search("how do I get paid").map((h) => h.fact.id)).toEqual(["video"]);
    expect(withSynonyms.search("where can I get money").map((h) => h.fact.id)).toEqual(["video"]);
  });

  it("scores a synonym match below the same word typed directly", () => {
    const retriever = createRetriever(facts, PAGES, [{ t: ["paid"], x: ["reward"] }]);
    const viaSynonym = retriever.search("paid")[0]?.score ?? 0;
    const direct = retriever.search("reward")[0]?.score ?? 0;
    expect(viaSynonym).toBeGreaterThan(0);
    expect(viaSynonym).toBeLessThan(direct);
  });
});

describe("createRetriever: ranking", () => {
  const twins: Fact[] = [
    fact("a-fact", "Gamma delta explained.", "LIVE", "/a/", "gamma"),
    fact("b-fact", "Gamma delta explained.", "LIVE", "/b/", "gamma"),
  ];
  const retriever = createRetriever(twins, PAGES);

  it("breaks an exact tie by fact id", () => {
    const hits = retriever.search("gamma");
    expect(hits.map((h) => h.fact.id)).toEqual(["a-fact", "b-fact"]);
    expect(hits[0]?.score).toBeCloseTo(hits[1]?.score ?? -1, 10);
  });

  it("puts the current page's fact first with boostPage", () => {
    const plain = retriever.search("gamma");
    const boosted = retriever.search("gamma", { boostPage: "/b/" });
    expect(boosted.map((h) => h.fact.id)).toEqual(["b-fact", "a-fact"]);
    expect(boosted[0]?.score).toBeCloseTo((plain[1]?.score ?? 0) * 1.35, 10);
    expect(boosted[1]?.score).toBeCloseTo(plain[0]?.score ?? 0, 10);
  });

  it("lifts the current page's fact over a slightly stronger one", () => {
    const facts: Fact[] = [
      fact("strong", "Gamma delta explained.", "LIVE", "/a/", "gamma delta"),
      fact("near", "Gamma delta explained.", "LIVE", "/b/", "gamma"),
    ];
    const r = createRetriever(facts, PAGES);
    expect(r.search("gamma delta")[0]?.fact.id).toBe("strong");
    expect(r.search("gamma delta", { boostPage: "/b/" })[0]?.fact.id).toBe("near");
  });

  it("ignores a boostPage that matches no fact", () => {
    const plain = retriever.search("gamma");
    const boosted = retriever.search("gamma", { boostPage: "/nowhere/" });
    expect(boosted).toEqual(plain);
  });
});

describe("createRetriever: limits", () => {
  const many: Fact[] = Array.from({ length: 8 }, (_v, i) =>
    fact(`f${String(i)}`, "Lorem ipsum dolor.", "LIVE", `/p${String(i)}/`),
  );
  const retriever = createRetriever(many, PAGES);

  it("returns at most k hits", () => {
    expect(retriever.search("lorem", { k: 2 })).toHaveLength(2);
    expect(retriever.search("lorem", { k: 1 })).toHaveLength(1);
    expect(retriever.search("lorem", { k: 8 })).toHaveLength(8);
  });

  it("defaults to 6 hits", () => {
    expect(retriever.search("lorem")).toHaveLength(6);
  });

  it("returns at most 3 hits from one page", () => {
    const crowded: Fact[] = Array.from({ length: 5 }, (_v, i) =>
      fact(`c${String(i)}`, "Lorem ipsum dolor.", "LIVE", "/help/"),
    );
    expect(createRetriever(crowded, PAGES).search("lorem", { k: 10 })).toHaveLength(3);
  });
});

describe("createHarness with the test profile", () => {
  function request(text: string): ChatRequest {
    return {
      sessionId: "123e4567-e89b-42d3-a456-426614174000",
      page: { path: "/" },
      messages: [{ role: "user", content: text }],
      hp: "",
    };
  }

  it("holds a NOT_BUILT fact in the profile for this check", () => {
    const held = testProfile.facts.find((f) => f.status === "NOT_BUILT");
    expect(held?.text).toContain("UNBUILT-TEXT");
  });

  it("never puts a NOT_BUILT fact into the model's messages", () => {
    const plan = createHarness(testProfile).plan(
      request("how do I earn a reward from the wallet video"),
    );
    expect(plan.kind).toBe("llm");
    if (plan.kind !== "llm") throw new Error("expected an llm plan");
    const sent = plan.messages.map((m) => m.content).join("\n");
    expect(sent).not.toContain("UNBUILT-TEXT");
    expect(sent).not.toContain("cash leaves the wallet");
    expect(sent).toContain("Testy rewards you for finishing a video");
  });

  it("answers a question that names the unbuilt topic with the fixed line, not the fact", () => {
    const plan = createHarness(testProfile).plan(request("can I get cash from the wallet"));
    expect(plan.kind).toBe("canned");
    if (plan.kind !== "canned") throw new Error("expected a canned plan");
    expect(plan.text).toBe("FIXED cash line.");
    expect(plan.text).not.toContain("UNBUILT-TEXT");
  });
});
