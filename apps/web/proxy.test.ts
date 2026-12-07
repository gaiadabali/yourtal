import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

function requestFor(path: string, cookieHeader = ""): NextRequest {
  // Untyped on purpose: the DOM `RequestInit` and Next's own (imported by
  // `NextRequest`'s constructor overload) disagree on `signal` under
  // `exactOptionalPropertyTypes`, and this object only ever needs `headers`.
  const init = cookieHeader ? { headers: { cookie: cookieHeader } } : {};
  return new NextRequest(new URL(path, "http://127.0.0.1:26343"), init);
}

/**
 * 1.7.c/1.7.e: proxy.ts is a coarse cookie-presence gate. These tests never
 * touch the API — that is exactly the point (the real check happens
 * server-side once 1.5.a lands).
 */
describe("proxy (1.7.c)", () => {
  it.each([
    "/home",
    "/watch",
    "/watch/abc-123",
    "/campaign",
    "/campaign/abc-123",
    "/store",
    "/store/listing-1",
    "/wallet",
    "/wallet/voucher",
    "/me",
    "/redeem",
    "/mail",
    "/mail/message/abc",
    "/competitions",
    "/competitions/abc-123",
    "/tenders",
    "/tenders/new",
    "/onboarding",
    "/onboarding/AU",
    "/quick",
    "/business",
    "/business/billing",
    "/studio",
    "/staff",
  ])("redirects %s to /login?returnTo= without a session", (path) => {
    const response = proxy(requestFor(path));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("returnTo")).toBe(path);
  });

  it("passes a protected prefix through with a yt_session cookie", () => {
    const response = proxy(requestFor("/wallet", "yt_session=abc123"));
    expect(response.status).not.toBe(307);
    expect(response.headers.get("location")).toBeNull();
  });

  it("preserves the query string in returnTo", () => {
    const response = proxy(requestFor("/store?highlight=listing-1"));
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.searchParams.get("returnTo")).toBe("/store?highlight=listing-1");
  });

  it.each(["/id", "/login", "/merchant/pair", "/api/health"])(
    "leaves %s public with no cookies at all",
    (path) => {
      const response = proxy(requestFor(path));
      expect(response.status).not.toBe(307);
    },
  );

  // 3.5.d/11.1.a's route-redirects rule: `/` is the signed-in home, never a
  // login wall — and, signed out, its own public landing page (no IP
  // redirect to /au).
  it("renders / directly signed out (no redirect) and sends it to /home signed in", () => {
    const signedOut = proxy(requestFor("/"));
    expect(signedOut.status).not.toBe(307);
    expect(signedOut.headers.get("location")).toBeNull();
    const signedIn = proxy(requestFor("/", "yt_session=token"));
    expect(new URL(signedIn.headers.get("location") ?? "").pathname).toBe("/home");
  });

  // V1: the reviewer's guide in either language, under the address people guess.
  it.each([
    ["/id/review", "/review", "?lang=id"],
    ["/au/review", "/review", "?lang=en"],
  ])("sends %s to the one reviewer's guide in that language", (path, to, search) => {
    const response = proxy(requestFor(path));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect([location.pathname, location.search]).toEqual([to, search]);
  });

  it("redirects an unpaired /merchant route to /merchant/pair", () => {
    const response = proxy(requestFor("/merchant/devices"));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/merchant/pair");
  });

  it("passes a /merchant route with a yt_device cookie", () => {
    const response = proxy(requestFor("/merchant/devices", "yt_device=device-token"));
    expect(response.status).not.toBe(307);
  });

  it("never treats a yt_session cookie as good enough for /merchant (device credential, not a personal session)", () => {
    const response = proxy(requestFor("/merchant/devices", "yt_session=abc123"));
    expect(response.status).toBe(307);
  });
});

describe("proxy on staging (2.3.a)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("marks every response noindex on staging, redirects included", () => {
    vi.stubEnv("APP_ENV", "staging");
    expect(proxy(requestFor("/")).headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(proxy(requestFor("/wallet")).headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("leaves other environments alone", () => {
    vi.stubEnv("APP_ENV", "production");
    expect(proxy(requestFor("/")).headers.get("x-robots-tag")).toBeNull();
  });
});
