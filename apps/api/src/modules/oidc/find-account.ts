import type { FindAccount, KoaContextWithOIDC } from "oidc-provider";
import { claimsFor } from "./claims";
import type { YourTalClient } from "./clients";
import { clientById, isSignInClient } from "./clients";
import type { OidcStore } from "./oidc-store";
import { signInBlock } from "./sign-in-checks";

/**
 * The provider's `findAccount`, from YourTal's identity tables. The library
 * swaps `sub` for the pairwise identifier and keeps only the claims of the
 * granted scopes.
 *
 * It runs at resume, at the token endpoint and at userinfo, so it repeats the
 * docs/26 §1.5 checks for the client asking: an account that is gone,
 * unverified, on hold (a legacy under-18 account is) or in the wrong region
 * issues nothing (resume goes back to YourTal's screen, /token answers
 * invalid_grant, /me invalid_token).
 */
export function findAccountFrom(
  store: Pick<OidcStore, "findAccount">,
  clients: () => readonly YourTalClient[],
  now: () => Date = () => new Date(),
): FindAccount {
  return async (ctx, accountId) => {
    const client = clientById(clients(), clientIdOf(ctx) ?? "");
    if (client === undefined || !isSignInClient(client)) return undefined;
    const account = await store.findAccount(accountId);
    if (account === null) return undefined;
    const check = signInBlock(account, client, now());
    if (!check.ok) return undefined;
    return {
      accountId,
      claims: () => ({ sub: accountId, ...claimsFor(account) }),
    };
  };
}

/** Typed as always there; a request with no client yet has none. */
function clientIdOf(ctx: KoaContextWithOIDC): string | undefined {
  return (ctx.oidc as { client?: { clientId: string } }).client?.clientId;
}
