"use server";

import {
  fileSenderAppeal,
  paySenderInvoice,
  type AppealOutcome,
  type SenderPayOutcome,
} from "./sender-pay-data";

/** The pay page's buttons: opening the page changes nothing, these POSTs do. */
export async function payInvoiceAction(
  domain: string,
  sig: string,
  ref: string,
  idempotencyKey: string,
): Promise<SenderPayOutcome> {
  return paySenderInvoice(domain, sig, ref, idempotencyKey);
}

export async function fileAppealAction(
  domain: string,
  sig: string,
  contactEmail: string,
  reason: string,
): Promise<AppealOutcome> {
  return fileSenderAppeal(domain, sig, contactEmail, reason);
}
