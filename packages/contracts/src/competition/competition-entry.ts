import * as z from "zod";
import { avatarContactSchema, avatarNameSchema } from "../avatar/avatar";

// Member-facing only (it carries the avatar's contact slots), so it lives apart from the
// business-facing shapes that business-facing-identity.test.ts walks.
/**
 * The entry form, filled from the avatar. Name and Spambank address are real; phone and P.O. Box
 * show only as issued (today a demo value from the simulated provider). When neither is really
 * issued the entry tells the business to use the avatar's email.
 */
export const competitionEntryFormSchema = z.object({
  competitionId: z.uuid(),
  avatarName: avatarNameSchema,
  email: avatarContactSchema,
  phone: avatarContactSchema,
  poBox: avatarContactSchema,
  contactVia: z.enum(["avatar_contacts", "avatar_email"]),
  /** False with a reason when this member cannot enter. */
  canEnter: z.boolean(),
  blockedReason: z.enum(["closed", "not_open_yet", "already_entered", "not_permitted"]).nullable(),
});
export type CompetitionEntryForm = z.infer<typeof competitionEntryFormSchema>;
