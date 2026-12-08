/**
 * The Postgres pool every `identity.*` repository connects through. Its own
 * file rather than living in `identity.module.ts` — the same reason
 * `auth/persistence/auth-db.token.ts` gives for itself: a controller that
 * `@Inject`s this token must not import it FROM the module file that imports
 * the controller, or `IDENTITY_DB` is still in its temporal dead zone when the
 * constructor decorator evaluates it.
 */
export const IDENTITY_DB = Symbol("IDENTITY_DB");
