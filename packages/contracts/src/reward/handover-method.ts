import * as z from "zod";

/** How a member receives a freebie, gift or prize (WP3). Counter is the default and the oldest. */
export const HANDOVER_METHODS = ["counter", "post", "email"] as const;
export const handoverMethodSchema = z.enum(HANDOVER_METHODS);
export type HandoverMethod = z.infer<typeof handoverMethodSchema>;

/** One to three different methods; omitted means the counter, so older clients keep working. */
export const handoverMethodsSchema = z
  .array(handoverMethodSchema)
  .min(1, "Tick at least one way to receive it.")
  .max(HANDOVER_METHODS.length)
  .refine((methods) => new Set(methods).size === methods.length, {
    message: "Each way to receive it is listed once.",
  });

export const DEFAULT_HANDOVER_METHODS: readonly HandoverMethod[] = ["counter"];

/** True when the list is exactly the counter. */
export function isCounterOnly(methods: readonly HandoverMethod[]): boolean {
  return methods.length === 1 && methods[0] === "counter";
}
