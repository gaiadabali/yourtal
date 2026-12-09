import { createOutputFilter } from "./guard-output";
import type { OutputFilter } from "./guard-output";
import { REDACTION_MARK, redactSensitive, screen, trimHistory } from "./guard-input";
import type { ChatMessage, LlmParams } from "./llm";
import { findFigures } from "./output-rules";
import { createRetriever } from "./retrieve";
import type { Hit } from "./retrieve";
import type { Actions, BrandProfile, ChatRequest, Fact, FixedLine, Source } from "./types";

/**
 * Between a visitor's message and the model (docs/32 §2.2, A6). Nothing here talks to the network.
 *
 *   plan(req)    honeypot, screen, the brand's pre-route (fixed lines for unbuilt features and refusals),
 *                small talk; otherwise retrieve LIVE facts and build the model's messages
 *   filter(plan) the streaming output guard for that plan
 *
 * A NOT_BUILT, LEGAL_HOLD or SIMULATED fact never reaches the model: the retriever indexes LIVE facts only, the core facts
 * are LIVE facts, and the figures an answer may state come from LIVE facts only.
 */

export interface CannedPlan {
  readonly kind: "canned";
  readonly route: "canned" | "refused";
  readonly intent: string;
  readonly text: string;
  readonly actions: Actions;
  readonly flags: string[];
}

export interface LlmPlan {
  readonly kind: "llm";
  readonly intent: string;
  readonly messages: ChatMessage[];
  readonly params: LlmParams;
  readonly flags: string[];
  readonly looking?: Source;
  readonly pagePath: string;
}

export type Plan = CannedPlan | LlmPlan;

export interface Harness {
  plan(req: ChatRequest): Plan;
  filter(plan: LlmPlan): OutputFilter;
}

export const PARAMS: LlmParams = Object.freeze({ max_tokens: 650, temperature: 0.3 });
const K = 6;
const CONTEXT_WORDS = 1300;
const RELATIVE_FLOOR = 0.45;
const LOOKING_MIN = 3;
/** Follow-ups that lean on the previous message ("how much is it?"). */
const ANAPHORA = /\b(it|this|that|they|them|those|these|its|one|ones|there|then)\b/i;

function actionsOf(line: FixedLine): Actions {
  const actions: Actions = { chips: [...line.chips] };
  if (line.cta !== undefined) actions.cta = line.cta;
  return actions;
}

export function createHarness(profile: BrandProfile): Harness {
  const retriever = createRetriever(profile.facts, profile.pages, profile.synonyms);
  const live = profile.facts.filter((f) => f.status === "LIVE");
  const core = live.filter((f) => f.core === true);
  const allowedFigures = new Set(live.flatMap((f) => findFigures(f.text)));

  const canned = (
    key: string,
    route: CannedPlan["route"],
    intent: string,
    flags: string[],
  ): CannedPlan => {
    const line = profile.fixedLine(key);
    return { kind: "canned", route, intent, text: line.text, actions: actionsOf(line), flags };
  };

  function retrieve(userTexts: readonly string[], here: string): Hit[] {
    const last = userTexts.at(-1) ?? "";
    const prev = userTexts.at(-2);
    const words = last.split(/\s+/).filter(Boolean).length;
    const query =
      prev !== undefined && (words < 6 || ANAPHORA.test(last)) ? `${prev} ${last}` : last;
    const raw = retriever.search(query, { k: K, ...(here === "" ? {} : { boostPage: here }) });
    const top = raw[0]?.score ?? 0;
    const out: Hit[] = [];
    let total = 0;
    for (const h of raw) {
      if (h.score < top * RELATIVE_FLOOR) break;
      const n = h.fact.text.split(/\s+/).length;
      if (out.length > 0 && total + n > CONTEXT_WORDS) continue;
      total += n;
      out.push(h);
    }
    return out;
  }

  return {
    plan(req) {
      // A form-filling bot: a friendly answer, and nothing it can learn from.
      if (req.hp.trim() !== "") return canned("greeting", "canned", "bot", ["honeypot"]);
      const last = req.messages.at(-1)?.content ?? "";
      const screened = screen(last);
      if (screened.verdict !== "ok" && screened.verdict !== "injection") {
        return canned(screened.verdict, "refused", screened.verdict, screened.flags);
      }
      const flags = [...screened.flags];
      // The pre-route reads the message with sensitive data already taken out, and the marks removed.
      const routed = profile.preRoute(redactSensitive(last).text.replace(REDACTION_MARK, " "));
      if (routed !== null) return canned(routed.key, routed.route, routed.key, flags);
      const intent = profile.classify(last);
      if (intent === "greeting" || intent === "thanks")
        return canned(intent, "canned", intent, flags);

      const userTexts = req.messages.filter((m) => m.role === "user").map((m) => m.content);
      const hits = retrieve(userTexts, req.page.path);
      const history = trimHistory(req.messages);
      if (history.redacted) flags.push("redacted");
      const facts: Fact[] = [...core];
      for (const h of hits) if (!facts.includes(h.fact)) facts.push(h.fact);
      const system = profile.systemPrompt({ facts, pagePath: req.page.path });
      const top = hits[0];
      const lookingPage =
        top !== undefined && top.score >= LOOKING_MIN && top.fact.page !== req.page.path
          ? top.fact.page
          : undefined;
      const lookingTitle = lookingPage === undefined ? undefined : profile.pages[lookingPage];
      return {
        kind: "llm",
        intent,
        messages: [{ role: "system", content: system }, ...history.messages],
        params: { ...PARAMS },
        flags,
        pagePath: req.page.path,
        ...(lookingPage !== undefined && lookingTitle !== undefined
          ? { looking: { title: lookingTitle, url: lookingPage } }
          : {}),
      };
    },

    filter(plan) {
      const cta = profile.defaultCta(plan.intent);
      return createOutputFilter({
        profile,
        allowedFigures,
        pagePath: plan.pagePath,
        ...(cta === undefined ? {} : { defaultCta: cta }),
        ...(plan.looking === undefined ? {} : { looking: plan.looking }),
      });
    },
  };
}
