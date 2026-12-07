import "server-only";

import { viewerAreaResponseSchema } from "@yourtal/contracts/areas/schema";
import type { ViewerAreaResponse } from "@yourtal/contracts/areas/schema";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiResult } from "@/lib/api/api-fetch";
import { meResponseSchema } from "@/lib/api/me-schema";
import type { MeResponse } from "@/lib/api/me-schema";
import { myProfileSchema } from "@yourtal/contracts/profile/api";
import type { MyProfile } from "@yourtal/contracts/profile/api";
import { signInMethodsSchema } from "@yourtal/contracts/identity/sign-in-methods";
import type { SignInMethods } from "@yourtal/contracts/identity/sign-in-methods";
import { connectedAppsResponseSchema } from "@yourtal/contracts/me/connected-app";
import type { ConnectedAppsResponse } from "@yourtal/contracts/me/connected-app";
import { linkedAppsResponseSchema } from "@yourtal/contracts/me/linked-app";
import type { LinkedAppsResponse } from "@yourtal/contracts/me/linked-app";
import {
  autoplayResponseSchema,
  consentsResponseSchema,
  followsResponseSchema,
  interestsResponseSchema,
  notificationPreferencesResponseSchema,
} from "./me-schemas";
import type {
  AutoplayResponse,
  ConsentsResponse,
  FollowsResponse,
  InterestsResponse,
  NotificationPreferencesResponse,
} from "./me-schemas";

/**
 * Live reads for the Me page (6.7.a) — one function per `GET`, each a thin
 * `apiFetch` call. `page.tsx` runs every one of these in parallel via
 * `Promise.all` and hands each `ApiResult` straight to the section that
 * owns it, so one dead endpoint degrades only its own section rather than
 * blanking the page (the "API-down state" every Phase 6 screen task
 * requires) — see that file for how each `ApiResult` becomes a
 * loading/empty/error/data render.
 */

export function getMeProfile(): Promise<ApiResult<MeResponse>> {
  return apiFetch("/api/me", meResponseSchema);
}

export function listConsents(): Promise<ApiResult<ConsentsResponse>> {
  return apiFetch("/api/me/consents", consentsResponseSchema);
}

export function listInterests(): Promise<ApiResult<InterestsResponse>> {
  return apiFetch("/api/me/interests", interestsResponseSchema);
}

export function listFollows(): Promise<ApiResult<FollowsResponse>> {
  return apiFetch("/api/me/follows", followsResponseSchema);
}

export function getNotificationPreferences(): Promise<ApiResult<NotificationPreferencesResponse>> {
  return apiFetch("/api/me/notifications/preferences", notificationPreferencesResponseSchema);
}

export function getAutoplaySetting(): Promise<ApiResult<AutoplayResponse>> {
  return apiFetch("/api/me/settings/autoplay", autoplayResponseSchema);
}

export function listLinkedApps(): Promise<ApiResult<LinkedAppsResponse>> {
  return apiFetch("/api/me/linked-apps", linkedAppsResponseSchema);
}

/** Docs/29 Y3: live sign-in consents. Not `listConsents`: its `latestPerPurpose` groups by purpose, so two apps collapse into one. */
export function listConnectedApps(): Promise<ApiResult<ConnectedAppsResponse>> {
  return apiFetch("/api/me/connected-apps", connectedAppsResponseSchema);
}

/** F116: the viewer's declared area. The API refuses a teen, so callers ask only for an adult. */
export function getViewerArea(): Promise<ApiResult<ViewerAreaResponse>> {
  return apiFetch("/api/me/settings/area", viewerAreaResponseSchema);
}

/** The account's passkeys and whether an authenticator app is on. */
export function getSignInMethods(): Promise<ApiResult<SignInMethods>> {
  return apiFetch("/api/auth/sign-in-methods", signInMethodsSchema);
}

/** The member's levelled profile (`GET /api/me/profile`): level, uplift, and the three sources. */
export function getMyLevels(): Promise<ApiResult<MyProfile>> {
  return apiFetch("/api/me/profile", myProfileSchema);
}
