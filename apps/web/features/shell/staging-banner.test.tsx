import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import { StagingBanner } from "./staging-banner";
import { isStaging, showStagingBanner } from "./app-env";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("staging posture", () => {
  it("is off unless APP_ENV is staging", () => {
    vi.stubEnv("APP_ENV", "dev");
    expect(isStaging()).toBe(false);
    vi.stubEnv("APP_ENV", "staging");
    expect(isStaging()).toBe(true);
  });

  it("shows the banner on staging unless STAGING_BANNER switches it off", () => {
    vi.stubEnv("APP_ENV", "staging");
    vi.stubEnv("STAGING_BANNER", "");
    expect(showStagingBanner()).toBe(true);
    for (const off of ["off", "OFF", "0", "false"]) {
      vi.stubEnv("STAGING_BANNER", off);
      expect(showStagingBanner()).toBe(false);
      expect(isStaging()).toBe(true); // noindex, demo sign-in etc. keep working
    }
    vi.stubEnv("STAGING_BANNER", "on");
    expect(showStagingBanner()).toBe(true);
  });

  it("never shows the banner outside staging", () => {
    vi.stubEnv("APP_ENV", "dev");
    vi.stubEnv("STAGING_BANNER", "on");
    expect(showStagingBanner()).toBe(false);
  });

  it("renders the banner in the document's language", () => {
    render(<StagingBanner lang="id-ID" />);
    expect(screen.getByRole("complementary").textContent).toContain("pembayaran disimulasikan");
    expect(
      screen.getByRole("complementary", { name: "Pemberitahuan staging" }),
    ).toBeInTheDocument();
  });

  it("names the banner, so it is told apart from the side rail and a page's aside", () => {
    render(<StagingBanner lang="en-AU" />);
    expect(screen.getByRole("complementary", { name: "Staging notice" })).toBeInTheDocument();
  });

  it("falls back to English for an unknown lang", () => {
    render(<StagingBanner lang="fr-FR" />);
    expect(screen.getByRole("complementary").textContent).toContain("payments simulated");
  });

  it("keeps every crawler out on staging", () => {
    vi.stubEnv("APP_ENV", "staging");
    expect(robots().rules).toStrictEqual({ userAgent: "*", disallow: "/" });
    vi.stubEnv("APP_ENV", "dev");
    expect(robots().rules).not.toStrictEqual({ userAgent: "*", disallow: "/" });
  });

  it("allows only the locale roots and trees, never a bare prefix like /id", () => {
    vi.stubEnv("APP_ENV", "dev");
    expect(robots().rules).toStrictEqual({
      userAgent: "*",
      allow: ["/au$", "/au/", "/id$", "/id/", "/llms.txt"],
      disallow: "/",
    });
  });
});
