import { EVENT_RECEIVERS } from "@yourtal/contracts/oidc/event-receivers";
import type { AppConfig } from "../../config/app-config";

/**
 * Group 3.9: the apps that may sign people in with YourTal (docs/26 §1.9).
 * Static and reviewed in a pull request: there is no dynamic registration.
 * Secrets and public keys are never here; `client-keys.ts` reads them from
 * the configured directory. Everything the consent screen says about an app
 * comes from this file, never from a request.
 */
export type Region = "AU" | "ID";
export type OperatedApp = "snapapp" | "ftr" | "god";

/** F125: the name on each app's consent screen. Settings, so legal names need no code change. */
export type Operators = Readonly<Record<OperatedApp, string>>;
export const DEFAULT_OPERATORS: Operators = {
  snapapp: "SnapApps",
  ftr: "Free Tax Returns",
  god: "Global Omni Data",
};

interface ClientBase {
  readonly clientId: string;
  /** The app, on the screens: "SnapApps". */
  readonly name: string;
  /** Which app, for the operator setting (F125). */
  readonly app: OperatedApp;
  /** The company named on the consent screen, from config (F125: brand names until the legal names). */
  readonly operator: string;
  /** Run by a company outside YourTal's group ("…, not by YourTal"). */
  readonly externalOperator: boolean;
  /** One pairwise `sub` per person per sector; an app's clients share it. */
  readonly sector: string;
  readonly allowedScopes: readonly string[];
  /** Where signed events go (docs/26 §2): set from `event-receivers.ts`, never here. */
  readonly eventsEndpoint?: string;
  /** Registered only in these environments. Empty: not registered yet. */
  readonly environments: readonly AppConfig["appEnv"][];
}

export interface SignInClient extends ClientBase {
  readonly kind: "web" | "native";
  readonly auth: "private_key_jwt" | "client_secret_basic" | "none";
  /**
   * Exact matches only (docs/26 §1.7): one per client, except SnapApp's phone app,
   * which also comes back on its verified App Link (3.3.e) and, in a browser (the PWA),
   * on its own return page there.
   */
  readonly redirectUris: readonly string[];
  readonly teens: "refuse" | "invite_only";
  readonly regions: readonly Region[];
  readonly privacyUrl: string;
  readonly termsUrl: string;
  /** "You'll go back to {returnHost}." */
  readonly returnHost: string;
  /**
   * The GOD brand whose logo the sign-in screens show beside YourTal's (the web's brand list):
   * `snapapp`, `ftr`, or `god` for the neutral GOD mark.
   */
  readonly brand: "snapapp" | "ftr" | "god";
}

export interface MachineClient extends ClientBase {
  readonly kind: "machine";
  readonly auth: "private_key_jwt";
}

export type YourTalClient = SignInClient | MachineClient;

/** Every sign-in client may ask for these; `account` and `openid` are required (docs/26 §1.4). */
export const SIGN_IN_SCOPES = ["openid", "email", "profile", "account"] as const;
export const REQUIRED_SIGN_IN_SCOPES = ["openid", "account"] as const;

type Definition<T> = T extends YourTalClient ? Omit<T, "operator"> : never;

const SNAPAPP = {
  name: "SnapApps",
  app: "snapapp",
  brand: "snapapp",
  externalOperator: false,
  sector: "snapapp-staging",
  // The website moved to snapapps.gaiada.com on 2026-11-27; the old host 301s to it. `returnHost` is only the
  // name the consent screen shows when the redirect is not an https URL on a registered host (the app's own scheme).
  privacyUrl: "https://snapapps.gaiada.com/legal/privacy",
  termsUrl: "https://snapapps.gaiada.com/legal/terms",
  returnHost: "snapapps.gaiada.com",
  teens: "invite_only",
  regions: ["AU", "ID"],
  allowedScopes: SIGN_IN_SCOPES,
  environments: ["dev", "staging"],
} as const;

const FTR = {
  name: "Free Tax Returns",
  app: "ftr",
  brand: "ftr",
  externalOperator: true,
  teens: "refuse",
  // F110: Australia only.
  regions: ["AU"],
  allowedScopes: SIGN_IN_SCOPES,
} as const;

const DEFINITIONS: readonly Definition<YourTalClient>[] = [
  {
    ...SNAPAPP,
    clientId: "snapapp-staging-web",
    kind: "web",
    auth: "private_key_jwt",
    redirectUris: [
      "https://snapapps.gaiada.com/auth/yourtal/callback",
      // The website's host before 2026-11-27, kept until SnapApps' WEB_PUBLIC_URL names the new one
      // (and for a sign-in already under way). Same client, same sector, same `sub`.
      "https://snapapp.gaiada.com/auth/yourtal/callback",
    ],
  },
  {
    ...SNAPAPP,
    clientId: "snapapp-staging-mobile",
    kind: "native",
    auth: "none",
    redirectUris: [
      "au.com.snapapps.app:/oauth/yourtal",
      // The App Link (3.3.e) on the website's host since 2026-11-27: snapapp.gaiada.com no longer resolves, so
      // APKs built from now on verify and return on snapapps.gaiada.com. Same client, same sector, same `sub`.
      "https://snapapps.gaiada.com/oauth/yourtal",
      // The App Link host of APKs before 2026-11-27: harmless, kept until those APKs are gone.
      "https://snapapp.gaiada.com/oauth/yourtal",
      // The phone app's browser build (PWA): the popup returns to its own origin and hands
      // the code back to the tab that opened it. Same client, same sector, same `sub`.
      "https://app.snapapps.gaiada.com/oauth/yourtal",
      // The PWA's host before 2026-11-27, kept until SnapApps' env names the new one.
      "https://snapapp.app.gaiada.com/oauth/yourtal",
    ],
  },
  {
    clientId: "snapapp-staging-server",
    name: SNAPAPP.name,
    app: SNAPAPP.app,
    externalOperator: false,
    sector: SNAPAPP.sector,
    kind: "machine",
    auth: "private_key_jwt",
    allowedScopes: ["teen_invites", "app_transfers", "spambank"],
    environments: ["dev", "staging"],
  },
  {
    // F124: FTR has no staging site. Its button shows only behind FTR's own
    // switch, which stays off for real users until F108 is settled.
    ...FTR,
    clientId: "ftr-web",
    sector: "ftr",
    kind: "web",
    auth: "client_secret_basic",
    redirectUris: ["https://freetaxreturns.com.au/api/auth/oauth2/callback/yourtal"],
    privacyUrl: "https://freetaxreturns.com.au/privacy",
    termsUrl: "https://freetaxreturns.com.au/terms",
    returnHost: "freetaxreturns.com.au",
    environments: ["dev", "staging"],
  },
  {
    // Spambank (spambank/BUILD.md 5.2): FTR's server names a person by FTR's own `sub` to switch
    // on, open and manage their mailbox. Its public key is `ftr-server.jwks.json` in the client
    // directory; without the file the client is simply not registered.
    clientId: "ftr-server",
    name: FTR.name,
    app: FTR.app,
    externalOperator: FTR.externalOperator,
    sector: "ftr",
    kind: "machine",
    auth: "private_key_jwt",
    allowedScopes: ["spambank"],
    environments: ["dev", "staging"],
  },
  {
    // Group 9.4.a: GOD's staff dashboard, allow-listed staff only. The dashboard itself
    // refuses a sign-in without a passkey (`amr` hwk) and any teen, and sends `max_age=0`
    // for its fresh passkey checks. No localhost redirect here: a developer's client lives
    // in local config only (docs/26 §1.7).
    clientId: "god-dashboard",
    name: "GOD dashboard",
    app: "god",
    brand: "god",
    externalOperator: false,
    sector: "god-staging",
    kind: "web",
    auth: "private_key_jwt",
    redirectUris: ["https://dashboard.god.gaiada.com/auth/callback"],
    teens: "refuse",
    regions: ["AU", "ID"],
    allowedScopes: SIGN_IN_SCOPES,
    // GOD publishes a privacy page and no terms; staff sign a paper agreement instead.
    privacyUrl: "https://god.gaiada.com/privacy/",
    termsUrl: "https://god.gaiada.com/privacy/",
    returnHost: "dashboard.god.gaiada.com",
    environments: ["dev", "staging"],
  },
];

function withOperator(definition: Definition<YourTalClient>, operators: Operators): YourTalClient {
  const receiver = EVENT_RECEIVERS.find((one) => one.clientId === definition.clientId);
  return {
    ...definition,
    operator: operators[definition.app],
    ...(receiver === undefined ? {} : { eventsEndpoint: receiver.endpoint }),
  };
}

/** Every client in every environment, with the default operator names: for tests and review. */
export const CLIENTS: readonly YourTalClient[] = DEFINITIONS.map((definition) =>
  withOperator(definition, DEFAULT_OPERATORS),
);

export function clientsFor(
  appEnv: AppConfig["appEnv"],
  operators: Operators = DEFAULT_OPERATORS,
): readonly YourTalClient[] {
  return DEFINITIONS.filter((definition) => definition.environments.includes(appEnv)).map(
    (definition) => withOperator(definition, operators),
  );
}

export function isSignInClient(client: YourTalClient): client is SignInClient {
  return client.kind !== "machine";
}

export function clientById(
  clients: readonly YourTalClient[],
  clientId: string,
): YourTalClient | undefined {
  return clients.find((client) => client.clientId === clientId);
}

/**
 * The site the consent screen says the person goes back to. One client can
 * have several https return sites (SnapApp's phone client returns to its App
 * Link host or to the PWA's own host), so it is the host of the redirect URI
 * this sign-in actually uses, never a guess from the client. A custom-scheme
 * redirect (the app itself), or anything not registered, keeps the client's
 * configured `returnHost`.
 */
export function returnHostFor(client: SignInClient, redirectUri: unknown): string {
  if (typeof redirectUri !== "string" || !client.redirectUris.includes(redirectUri)) {
    return client.returnHost;
  }
  const uri = new URL(redirectUri);
  return uri.protocol === "https:" ? uri.host : client.returnHost;
}

/**
 * Group 4.8.a (docs/30 §5): which app's server may send what to which app.
 * Reviewed like the clients; a route is live only where its destination is
 * registered as a sign-in client.
 */
export interface TransferRoute {
  readonly kind: "deduction-bundle-v1";
  readonly fromSector: string;
  /** The app the caller names (`to`). */
  readonly to: OperatedApp;
  readonly toClientId: string;
  readonly regions: readonly Region[];
  readonly environments: readonly AppConfig["appEnv"][];
}

export const TRANSFER_ROUTES: readonly TransferRoute[] = [
  {
    kind: "deduction-bundle-v1",
    fromSector: SNAPAPP.sector,
    to: "ftr",
    toClientId: "ftr-web",
    regions: ["AU"],
    // Production waits for F108, the import switch and the founder's Q1 (docs/30 §11).
    environments: ["dev", "staging"],
  },
];

/** This environment's routes whose destination is registered. */
export function transferRoutesFor(
  appEnv: AppConfig["appEnv"],
  registered: readonly YourTalClient[],
): readonly TransferRoute[] {
  return TRANSFER_ROUTES.filter((route) => {
    const to = clientById(registered, route.toClientId);
    return route.environments.includes(appEnv) && to !== undefined && isSignInClient(to);
  });
}
