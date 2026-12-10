import type { AssistantCta, AnswerSource } from "@yourtal/contracts/assistant/chat";

/**
 * The brand-neutral engine's types (docs/32). A brand (`brands/yorti/`) supplies its facts, prompt, fixed lines,
 * links and topic rules through `BrandProfile`; the engine in `core/` never names a brand, a product or a figure.
 */

export type Role = "user" | "assistant";
export interface Msg {
  readonly role: Role;
  readonly content: string;
}

/** A visitor's request after the input guard: cleaned, bounded, the page path from the allow-list. */
export interface ChatRequest {
  readonly sessionId: string;
  readonly page: { readonly path: string };
  readonly messages: readonly Msg[];
  readonly hp: string;
}

export interface Actions {
  chips: string[];
  cta?: AssistantCta;
}

export type Source = AnswerSource;

/** How an answer was produced; one per log line. */
export type AnswerRoute = "model" | "canned" | "refused" | "filtered" | "limited" | "error";

/**
 * One fact the assistant may stand on. LIVE facts are retrievable; NOT_BUILT, LEGAL_HOLD and SIMULATED facts are
 * kept for the record and never reach the model as prose (a fixed line answers their topic instead). SIMULATED
 * means the feature runs in the app as a demo, with no real money or post: it may only be described by the
 * brand's one approved line, never as live.
 */
export type FactStatus = "LIVE" | "NOT_BUILT" | "LEGAL_HOLD" | "SIMULATED";
export interface Fact {
  readonly id: string;
  readonly text: string;
  readonly status: FactStatus;
  /** Where the claim comes from: `repo@sha path:line`, or the register row. */
  readonly source: string;
  /** The day the owner approved this wording, or null while it is a draft. */
  readonly approvedOn: string | null;
  /** The site page the fact is about, from the brand's page list. */
  readonly page: string;
  /** Extra words people use for this topic, for retrieval only. */
  readonly keywords?: string;
  /** Always given to the model (when LIVE), whatever the question: who the brand is, who may join. */
  readonly core?: boolean;
}

/** Retrieval synonyms: any phrase in `t` adds every word of `x` to the query at a lower weight. */
export interface Synonyms {
  readonly t: readonly string[];
  readonly x: readonly string[];
}

export interface FixedLine {
  readonly text: string;
  readonly chips: readonly string[];
  readonly cta?: AssistantCta;
}

/** What the brand pre-route decided about a message before any model call. */
export interface PreRoute {
  readonly key: string;
  readonly route: "canned" | "refused";
}

/** Why the output guard withdrew a model answer. */
export type SafeWhy = "figure" | "promise" | "banned" | "unbuilt" | "empty";

export interface BrandProfile {
  readonly id: string;
  /** The assistant's display name. */
  readonly name: string;
  /** Sent to OpenRouter as HTTP-Referer and X-Title: this brand's own, never another app's. */
  readonly referer: string;
  readonly appTitle: string;
  /** The one contact address an answer may show. */
  readonly contactEmail: string;
  /** Site pages: path -> title. Also the allow-list for the page path in a request and in the log. */
  readonly pages: Readonly<Record<string, string>>;
  /** The href to keep for a link, or null to drop it. */
  allowedHref(href: string): string | null;
  readonly facts: readonly Fact[];
  readonly synonyms: readonly Synonyms[];
  /** Topics the server answers itself, checked on the latest message after screening. */
  preRoute(text: string): PreRoute | null;
  fixedLine(key: string): FixedLine;
  safeReply(why: SafeWhy): FixedLine;
  errorText(code: "rate_limited" | "busy" | "unavailable"): string;
  /** Phrases an answer must never contain (banned copy, other brands): any hit withdraws the answer. */
  readonly banned: readonly RegExp[];
  /** Topics the model must not talk about (unbuilt features): any hit withdraws the answer. */
  readonly unbuilt: readonly RegExp[];
  /** Multi-word phrases held back until complete, so a phrase split over deltas never shows in part. */
  readonly heldPhrases: readonly string[];
  classify(text: string): string;
  defaultCta(intent: string): AssistantCta | undefined;
  systemPrompt(input: { readonly facts: readonly Fact[]; readonly pagePath: string }): string;
}
