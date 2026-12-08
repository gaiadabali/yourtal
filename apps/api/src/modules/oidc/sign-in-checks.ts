import type {
  InteractionSend,
  InteractionSharing,
  SignInRefusal,
} from "@yourtal/contracts/oidc/interaction";
import type { TransferProblem } from "@yourtal/contracts/oidc/transfer";
import type { OidcAccount } from "./claims";
import { isAdultAccount } from "./claims";
import type { SignInClient } from "./clients";
import type { AppConsent } from "./oidc-store";

/** Whether the app's `transfer` may be sent by this person now (docs/30 §5), as the send screen needs it. */
export type SendCheck =
  | { readonly ok: true; readonly send: InteractionSend }
  | { readonly ok: false; readonly problem: TransferProblem };

export type SignInState =
  | { readonly screen: "login" | "create" }
  | { readonly screen: "verify_email" | "sign_in_again"; readonly account: OidcAccount }
  | {
      readonly screen: "refused";
      readonly account: OidcAccount;
      readonly refusal: SignInRefusal;
      /** Set with `send_refused` only. */
      readonly sendProblem: TransferProblem | null;
    }
  | {
      readonly screen: "consent" | "continue";
      readonly account: OidcAccount;
      readonly sharing: InteractionSharing;
    }
  | {
      readonly screen: "send";
      readonly account: OidcAccount;
      readonly sharing: InteractionSharing;
      readonly send: InteractionSend;
    };

export interface SignInInput {
  /** Null when there is no valid YourTal session. */
  readonly account: OidcAccount | null;
  readonly client: SignInClient;
  readonly scopes: readonly string[];
  /** The request's `prompt` values. */
  readonly prompts: ReadonlySet<string>;
  readonly consent: AppConsent | null;
  /** The consent wording in force for the person's region; consent to an older one does not count. */
  readonly policyVersionId: string | undefined;
  /** The app asked for a newer sign-in than the session's (`signInTooOld`). */
  readonly signInAgain: boolean;
  /** The session came from the staging demo sign-in (amr `demo`). */
  readonly demoSession?: boolean;
  /** Set when the app sent `transfer`: checks it for the signed-in person. */
  readonly checkSend?: (account: OidcAccount) => Promise<SendCheck>;
  readonly now: Date;
}

/**
 * Whether the app asked for a newer sign-in than the YourTal session's own
 * (OIDC `prompt=login` and `max_age`; the library turns `max_age=0` into
 * `prompt=login`). `prompt=login` is met only by a sign-in finished after this
 * sign-in to the app began; `max_age` by one at most that many seconds old,
 * counted in whole seconds as the ID token's `auth_time` is.
 */
export function signInTooOld(input: {
  readonly authTime: Date;
  /** When the provider started this interaction, epoch seconds (its `iat`). */
  readonly interactionStartedAt: number;
  readonly prompts: ReadonlySet<string>;
  readonly maxAge: number | undefined;
  readonly now: Date;
}): boolean {
  const authTime = input.authTime.getTime();
  const authSeconds = Math.floor(authTime / 1000);
  // `iat` is whole seconds, so a sign-in under a second before the app asked counts as after it:
  // being stricter would loop a re-sign-in that finishes in the same second.
  if (input.prompts.has("login")) {
    if (!Number.isFinite(input.interactionStartedAt) || !Number.isFinite(authTime)) return true;
    if (authTime < input.interactionStartedAt * 1000) return true;
  }
  if (input.maxAge === undefined) return false;
  if (!Number.isFinite(input.maxAge) || !Number.isFinite(authSeconds)) return true;
  return Math.floor(input.now.getTime() / 1000) - authSeconds > input.maxAge;
}

/** The claims the consent screen lists, from the scopes asked for. */
export function sharedClaims(scopes: readonly string[]): InteractionSharing["claims"] {
  const claims: InteractionSharing["claims"] = [];
  if (scopes.includes("profile")) claims.push("name");
  if (scopes.includes("email")) claims.push("email");
  if (scopes.includes("account")) claims.push("age_band", "region");
  return claims;
}

function consentCovers(input: SignInInput): boolean {
  const { consent } = input;
  if (consent === null || consent.endedAt !== null) return false;
  if (input.prompts.has("consent")) return false;
  if (input.policyVersionId === undefined || consent.policyVersionId !== input.policyVersionId) {
    return false;
  }
  // A consent a guardian gave for a then-minor never counts: the adult agrees for themselves.
  if (consent.grantedVia === "guardian_invite") return false;
  return input.scopes.every((scope) => consent.scopes.includes(scope));
}

export type SignInCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly block: "verify_email" | SignInRefusal };

/**
 * docs/26 §1.5 checks 1 to 3, in order: email verified, not on hold (an
 * account under 18 is held for good), region. Also run by findAccount when a
 * code or token is issued, so nothing that changed since the screen (a
 * suspension) slips through.
 */
export function signInBlock(account: OidcAccount, client: SignInClient, now: Date): SignInCheck {
  if (!account.emailVerified || account.email === null) {
    return { ok: false, block: "verify_email" };
  }
  if (account.suspended || !isAdultAccount(account, now)) {
    return { ok: false, block: "account_on_hold" };
  }
  if (!client.regions.includes(account.region)) {
    return { ok: false, block: "region_not_supported" };
  }
  return { ok: true };
}

/** Staging test kit: the only clients a password-less demo session may sign in to. */
export const DEMO_SIGN_IN_CLIENT = /^snapapp-staging-/;

/**
 * docs/26 §1.5, in order, once the person is known and before any code is
 * issued; then a fresh sign-in when the app asked for one (§1.4).
 */
export async function decideSignIn(input: SignInInput): Promise<SignInState> {
  const { account, client } = input;
  if (account === null) return { screen: input.prompts.has("create") ? "create" : "login" };
  const check = signInBlock(account, client, input.now);
  if (!check.ok) {
    const { block } = check;
    if (block === "verify_email") return { screen: "verify_email", account };
    return { screen: "refused", account, refusal: block, sendProblem: null };
  }
  if (input.demoSession === true && !DEMO_SIGN_IN_CLIENT.test(client.clientId)) {
    return {
      screen: "refused",
      account,
      refusal: "demo_sign_in_not_allowed",
      sendProblem: null,
    };
  }
  if (input.signInAgain) return { screen: "sign_in_again", account };

  const sharing: InteractionSharing = {
    claims: sharedClaims(input.scopes),
    ageBand: "adult",
    region: account.region,
  };
  if (!consentCovers(input)) return { screen: "consent", account, sharing };
  // docs/30 §5: a send is asked only once the app's consent stands; before it,
  // the consent screen shows and nothing is approved.
  if (input.checkSend === undefined) return { screen: "continue", account, sharing };
  const send = await input.checkSend(account);
  if (!send.ok) {
    const { problem } = send;
    return { screen: "refused", account, refusal: "send_refused", sendProblem: problem };
  }
  return { screen: "send", account, sharing, send: send.send };
}
