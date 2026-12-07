export const SPAMBANK_DRIVER = Symbol("SPAMBANK_DRIVER");
export const SPAMBANK_CONFIG = Symbol("SPAMBANK_CONFIG");
/** The opt-out routes' context (`autoreply/mount-optout.ts`), mounted on the raw Fastify instance by main.ts. */
export const SPAMBANK_OPTOUT_CONTEXT = Symbol("SPAMBANK_OPTOUT_CONTEXT");
/** The pay-to-reach sender routes' context (`reach/mount-reach.ts`), mounted by main.ts. */
export const SPAMBANK_REACH_CONTEXT = Symbol("SPAMBANK_REACH_CONTEXT");
