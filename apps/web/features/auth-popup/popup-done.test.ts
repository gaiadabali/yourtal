import { describe, expect, it } from "vitest";
import { WEBSITE_OPENER_ORIGINS, websiteOrigin } from "./popup-done";
import { internalReturnPath } from "@/lib/api/return-to";
import { popupDonePath } from "./god-auth-popup";

describe("GOD websites that may open YourTal's sign-in", () => {
  it("lists Spambank's and YourTal's sites only, by key", () => {
    expect(WEBSITE_OPENER_ORIGINS).toEqual([
      "https://yourtal.gaiada.com",
      "https://spambank.gaiada.com",
    ]);
    expect(websiteOrigin("spambank")).toBe("https://spambank.gaiada.com");
    expect(websiteOrigin("snapapp")).toBeNull();
    expect(websiteOrigin("https://evil.example")).toBeNull();
    expect(websiteOrigin(null)).toBeNull();
  });

  it("keeps the done address a valid returnTo for /login, with or without a site", () => {
    const pid = "0123456789abcdef0123456789abcdef";
    const done = `${popupDonePath(pid, "/mail")}&site=spambank`;
    expect(internalReturnPath(done)).toBe(done);
  });
});
