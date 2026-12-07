/**
 * Pay-to-reach payment providers. There is exactly one: the SIMULATED provider. It moves no money, calls
 * nothing outside the process and is refused in production twice over: here (it throws when built with
 * `appEnv: "production"`) and at boot (`SPAMBANK_PAY_TO_REACH=simulated` fails the config). The database
 * repeats it: `spambank.reach_payment.provider` can only be 'simulated'.
 */

export interface ChargeRequest {
  readonly paymentId: string;
  readonly currency: "AUD" | "IDR";
  readonly amountMinor: number;
  /** The invoice reference, as a real provider would show it on a statement. */
  readonly reference: string;
}

export type ChargeResult = { readonly ok: true } | { readonly ok: false; readonly code: string };

export interface ReachPaymentProvider {
  readonly name: "simulated";
  charge(request: ChargeRequest): Promise<ChargeResult>;
}

export class SimulatedReachPaymentProvider implements ReachPaymentProvider {
  readonly name = "simulated" as const;

  constructor(
    appEnv: "dev" | "staging" | "production" | undefined,
    /** Tests can make a charge fail; the default always succeeds. */
    private readonly decide: (request: ChargeRequest) => ChargeResult = () => ({ ok: true }),
  ) {
    if (appEnv === "production") {
      throw new Error("SimulatedReachPaymentProvider is refused on APP_ENV=production.");
    }
  }

  charge(request: ChargeRequest): Promise<ChargeResult> {
    if (!Number.isSafeInteger(request.amountMinor) || request.amountMinor <= 0) {
      return Promise.resolve({ ok: false, code: "invalid_amount" });
    }
    return Promise.resolve(this.decide(request));
  }
}
