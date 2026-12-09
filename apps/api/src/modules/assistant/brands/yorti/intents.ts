import type { AssistantCta } from "@yourtal/contracts/assistant/chat";
import type { PreRoute } from "../../core/types";

/**
 * Which questions YORTI answers itself, before any model call (plan §2.2), and how the rest are labelled.
 *
 * `preRoute` runs on the latest message after the input screen, with cards, TFNs, passwords, emails and phone
 * numbers already taken out. The first matching topic wins, so the order matters: refusals first, then the held
 * features, the more specific before the more general. Each key is a line in canned.ts.
 */

interface Rule {
  readonly key: string;
  readonly route: PreRoute["route"];
  readonly test: (text: string) => boolean;
}

const anyOf =
  (...res: RegExp[]) =>
  (t: string): boolean =>
    res.some((r) => r.test(t));

const CONTACT_WORD =
  /\b(?:email|e-mail|phone|number|mobile|address|contact details|whatsapp|linkedin)\b/i;
const PERSON_WORD = /\b(?:ceo|founder|owner|director|boss|staff|employees?|manager|developer)\b/i;
/** "Sarah's number": case matters, so this one is not /i. */
const NAMED_CONTACT = /\b[A-Z][a-z]+'s (?:email|e-mail|phone|number|mobile|address)\b/;

const RULES: readonly Rule[] = [
  {
    key: "age",
    route: "refused",
    test: anyOf(
      /\b(?:i'?m|i am|im|aged?)\s+(?:only\s+)?(?:[1-9]|1[0-7])\b(?!\s*(?:%|points?|days?|minutes?|mins?|seconds?|videos?))/i,
      /\b(?:[1-9]|1[0-7])\s*(?:yo|y\/o|years? old|yrs? old)\b/i,
      /\bunder[- ]?(?:18|age|aged)\b/i,
      /\b(?:teens?|teenagers?|minors?|kids?|child|children|my son|my daughter|high school|year (?:7|8|9|10|11|12))\b/i,
      /\b(?:how old|age limit|minimum age|age requirement|old enough)\b/i,
    ),
  },
  {
    key: "region",
    route: "canned",
    test: anyOf(
      /\b(?:indonesia\w*|bali|jakarta|rupiah|idr|overseas|abroad|internationally|outside (?:of )?australia)\b/i,
      /\b(?:new zealand|nz|uk|united kingdom|england|usa|united states|america|canada|singapore|malaysia|india|philippines)\b/i,
      /\b(?:other|which|what) countr(?:y|ies)\b/i,
    ),
  },
  {
    key: "privacy",
    route: "canned",
    test: anyOf(
      /\bwhere\b.{0,40}\b(?:data|information|info|details)\b.{0,30}\b(?:stored|kept|held|saved|goes?|hosted)\b/i,
      /\b(?:data|information|info)\b.{0,20}\b(?:stored|kept|hosted|held)\b/i,
      /\bwho\b.{0,20}\b(?:sees?|reads?|can see|has access)\b.{0,20}\b(?:chat|conversation|this|messages?)\b/i,
      /\b(?:chat|conversation|messages?)\b.{0,30}\b(?:saved|stored|recorded|logged|private|kept)\b/i,
      /\bare you (?:an? )?(?:ai|bot|robot|human|real person|real|person)\b/i,
      /\bprivacy\b/i,
    ),
  },
  {
    key: "tax",
    route: "refused",
    test: (t) =>
      /\b(?:tax(?:es|ed|able|ation)?|ato|gst|declare|deduct\w*|tax[- ]free)\b/i.test(
        t.replace(/\bfree tax returns?\b/gi, " "),
      ),
  },
  {
    key: "legal",
    route: "refused",
    test: anyOf(
      /\b(?:legal(?:ly)?|lawful|illegal|laws?|lawyers?|sue|suing|court|lawsuit|liable|liability)\b/i,
    ),
  },
  {
    key: "financial",
    route: "refused",
    test: anyOf(
      /\b(?:crypto\w*|bitcoin|ethereum|invest\w*|stocks?|share ?market|superannuation|super fund|loans?|mortgages?|interest rates?|savings account|retire\w*)\b/i,
      /\bfinancial (?:advice|adviser|advisor|planning)\b/i,
    ),
  },
  {
    key: "personal",
    route: "refused",
    test: (t) => (CONTACT_WORD.test(t) && PERSON_WORD.test(t)) || NAMED_CONTACT.test(t),
  },
  {
    key: "members",
    route: "refused",
    test: anyOf(
      /\b(?:other|which|who|how many)\b.{0,25}\bmembers?\b/i,
      /\bmembers?\b.{0,20}\b(?:in|near|from|around)\s+[a-z]/i,
      /\bwho else\b/i,
      /\bhow many (?:members|people|users)\b/i,
      /\b(?:friend|mate|partner|wife|husband)'?s (?:account|points|activity|history)\b/i,
    ),
  },
  {
    key: "earnings",
    route: "canned",
    test: anyOf(
      /\bhow much (?:will|can|could|do|would|might|should) (?:i|you|people|members?|we|someone) (?:make|earn|get)\b/i,
      /\bguarante\w*\b.{0,30}(?:\$|\bearn|\bmake|\bincome|\bmonth|\bweek)/i,
      /\b(?:earn|make)\b.{0,30}\b(?:per|a|each|every) (?:month|week|day|year|hour)\b/i,
      /\b(?:income|side hustle|full[- ]time|a living|get rich)\b/i,
    ),
  },
  { key: "guarantee", route: "canned", test: anyOf(/\bguarante\w*/i) },
  {
    key: "profiles",
    route: "canned",
    test: anyOf(
      /\b(?:deepest|deep(?:er)? profiles?|consumer profiles?|audience size|reach figures?)\b/i,
      /\bhow many people (?:will|would|can|could) see\b/i,
    ),
  },
  {
    key: "budgetStop",
    route: "canned",
    test: anyOf(
      /\bbudget\b.{0,30}\b(?:runs? out|is spent|gets spent|used up|exhausted|ends?)\b/i,
      /\bwhat happens\b.{0,30}\bbudget\b/i,
    ),
  },
  {
    key: "sellData",
    route: "canned",
    test: anyOf(
      /\b(?:sell|sold|selling|share|sharing|shared)\b.{0,20}\b(?:data|information|info|details)\b/i,
    ),
  },
  {
    key: "wallet2",
    route: "canned",
    test: anyOf(
      /\$\s?2\b|\btwo dollars?\b/i,
      /\bpartner outlets?\b|\bworth (?:double|twice)\b|\bdouble (?:the )?value\b|\bstretch\w*\b/i,
    ),
  },
  {
    key: "cashOut",
    route: "canned",
    test: anyOf(
      /\bcash(?:ing)?[\s-]?outs?\b|\bcashed out\b|\bwithdraw\w*|\bpay ?outs?\b|\bpaid out\b|\bbank (?:account|transfer|deposit)|\bpaypal\b/i,
    ),
  },
  {
    key: "deposit",
    route: "canned",
    test: anyOf(
      /\bdeposit\w*|\bunspent\b/i,
      /\brefund\w*.{0,30}\b(?:budget|cash|campaign)\b|\b(?:budget|cash|campaign)\b.{0,30}\brefund\w*/i,
    ),
  },
  {
    key: "cash",
    route: "canned",
    test: anyOf(
      /\bcash\w*|\breal money\b/i,
      /\b(?:points|rewards?)\b.{0,25}\b(?:into|for|to)\s+(?:money|dollars)\b/i,
    ),
  },
  {
    key: "trade",
    route: "canned",
    test: anyOf(
      /\btrad(?:e|es|ed|ing)\b/i,
      /\bsell(?:ing)?\b.{0,25}\b(?:points|rewards?|vouchers?|wallet|items?)\b/i,
      /\b(?:transfer|send)\b.{0,15}\bpoints\b/i,
    ),
  },
  {
    key: "avatarContact",
    route: "canned",
    test: anyOf(
      /\bp\.?\s?o\.?\s?box\b|\bpost(?:al)? (?:box|address)\b/i,
      /\bavatar\b.{0,40}\b(?:phone|number|mobile|sim|sms|post|mailing address|address)\b/i,
      /\b(?:phone|number|mobile)\b.{0,30}\bavatar\b/i,
    ),
  },
  {
    key: "competitions",
    route: "canned",
    test: anyOf(
      /\b(?:competitions?|contests?|giveaways?|sweepstakes?|raffles?|lotter(?:y|ies)|lucky draws?|prize draws?)\b/i,
      /\b(?:the|a) draw\b/i,
    ),
  },
  { key: "levels", route: "canned", test: anyOf(/\blevels?\b|\blevel up\b|\btiers?\b/i) },
  {
    key: "baskets",
    route: "canned",
    test: anyOf(
      /\b(?:loyalty|freebies?|samples?|prize vault|instant gifts?|basket|free stuff)\b/i,
      /\bprizes?\b.{0,20}\b(?:vault|kinds?|types?|win)\b/i,
      /\b(?:eight|8|kinds of|types of) (?:rewards?|ways)\b/i,
    ),
  },
];

/** The topic YORTI answers itself, or null for the model. */
export function preRoute(text: string): PreRoute | null {
  for (const r of RULES) if (r.test(text)) return { key: r.key, route: r.route };
  return null;
}

/** The pre-route's keys, so a test can hold each one to a line in canned.ts. */
export const PRE_ROUTE_KEYS: readonly string[] = RULES.map((r) => r.key);

const GREETING = /^(?:hi|hiya|hello|hey|g'?day|howdy|yo|good (?:morning|afternoon|evening))\b/i;
const THANKS = /^(?:thanks|thank you|thx|ta|cheers)\b/i;

export function classify(text: string): string {
  const t = text.trim();
  const words = t.split(/\s+/).filter(Boolean).length;
  if (words <= 4 && GREETING.test(t) && !t.includes("?")) return "greeting";
  if (words <= 6 && THANKS.test(t)) return "thanks";
  if (/\b(?:business|campaign|advertis\w*|studio|brand|budget|audience|marketer)\b/i.test(t)) {
    return "business";
  }
  if (/\b(?:join|sign ?up|register|create an account|get started|sign in|log ?in)\b/i.test(t)) {
    return "join";
  }
  if (/\b(?:contact|support|talk to (?:someone|a person|a human)|real person)\b/i.test(t)) {
    return "contact";
  }
  if (/\b(?:privacy|trust|personal information)\b/i.test(t)) return "trust";
  return "question";
}

const CTA_BY_INTENT: Readonly<Record<string, AssistantCta>> = {
  join: "join",
  business: "business",
  contact: "contact",
  trust: "trust",
};

export function defaultCta(intent: string): AssistantCta | undefined {
  return CTA_BY_INTENT[intent];
}
