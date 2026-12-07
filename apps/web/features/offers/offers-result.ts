import type { ApiError, ApiResult } from "@/lib/api/api-fetch";

/** A teen, or an account the policy refuses, gets 403: a plain "not available", never an error. */
export function isForbidden(error: ApiError): boolean {
  return error.kind === "http" && error.status === 403;
}

export type LoadState = "ok" | "unavailable" | "notFound" | "failed";

export function loadState(result: ApiResult<unknown>): LoadState {
  if (result.ok) return "ok";
  if (isForbidden(result.error)) return "unavailable";
  if (result.error.kind === "http" && result.error.status === 404) return "notFound";
  return "failed";
}

/** What a client island shows for a refused action: the API's own `code` picks the copy. */
export type ActionResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: string };

export function toActionResult<T>(result: ApiResult<T>): ActionResult<T> {
  if (result.ok) return { ok: true, value: result.data };
  return { ok: false, code: result.error.kind === "http" ? result.error.code : "failed" };
}
