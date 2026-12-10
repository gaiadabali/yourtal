import { webhookEventTypeSchema } from "@yourtal/contracts/merchant/merchant-developer-credential";
import { LOYALTY_CREDIT_REQUESTED_EVENT } from "@yourtal/contracts/reward/loyalty-credit-requested-event";

/**
 * The events the developers' webhook can deliver today: the voucher ones, which
 * `WebhookEventPublisher` sends. `webhookDeliveryEventSchema` accepts only these.
 */
export const LIVE_DEVELOPER_EVENT_TYPES: readonly string[] = webhookEventTypeSchema.options;

/**
 * Events defined for a later live path and NOT sent by anything yet. `loyalty.credit_requested`
 * is what a real loyalty partner would receive (plan 2.3); until a business has signed up the
 * demo ledger keeps the balance in `reward.*` and publishes nothing. Moving one into the live
 * list is the change that turns it on: add it to `webhookEventTypeSchema` and wire a producer.
 */
export const PLANNED_DEVELOPER_EVENT_TYPES: readonly string[] = [LOYALTY_CREDIT_REQUESTED_EVENT];

/** Every event type the developers' list knows, live or planned. */
export const DEVELOPER_EVENT_TYPES: readonly string[] = [
  ...LIVE_DEVELOPER_EVENT_TYPES,
  ...PLANNED_DEVELOPER_EVENT_TYPES,
];
