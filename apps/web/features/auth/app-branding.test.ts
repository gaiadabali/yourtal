import { describe, expect, it } from "vitest";
import { authAppBrand, authAppBrandFor } from "./app-branding";

describe("app branding for the hosted sign-in", () => {
  it("names the registered GOD apps with their own logos", () => {
    expect(authAppBrand("spambank")).toMatchObject({
      key: "spambank",
      name: "Spambank",
      logo: "/god/spambank.svg",
      accent: "#0B7285",
    });
    expect(authAppBrand("snapapp")).toMatchObject({ name: "SnapApps", logo: "/god/snapapps.svg" });
    expect(authAppBrand("ftr")).toMatchObject({ name: "Free Tax Returns", logo: "/god/ftr.svg" });
  });

  it("shows YourTal alone for YourTal, and the neutral GOD mark for an unknown client", () => {
    expect(authAppBrand("yourtal")).toBeNull();
    expect(authAppBrand(null)).toBeNull();
    expect(authAppBrand("brand-new-client", "New app")).toEqual({
      key: "god",
      name: "New app",
      logo: "/god/god.png",
      accent: "#0F172A",
    });
  });

  it("is Spambank on the way to Mail, directly or through a popup's return", () => {
    expect(authAppBrandFor("/mail", undefined)?.key).toBe("spambank");
    expect(authAppBrandFor("/mail/inbox?x=1", undefined)?.key).toBe("spambank");
    expect(authAppBrandFor("/auth/popup-done?pid=a&next=%2Fmail", undefined)?.key).toBe("spambank");
    expect(authAppBrandFor("/mailbox", undefined)).toBeNull();
  });

  it("takes ?app= only as one of the registered keys, never as text", () => {
    expect(authAppBrandFor("/connect/abc", "snapapp")?.name).toBe("SnapApps");
    expect(authAppBrandFor("/connect/abc", ["ftr", "snapapp"])?.name).toBe("Free Tax Returns");
    expect(authAppBrandFor("/connect/abc", "god")).toMatchObject({
      key: "god",
      name: "Global Omni Data",
    });
    expect(authAppBrandFor("/connect/abc", "<script>")).toBeNull();
    expect(authAppBrandFor(null, "Totally Real Bank")).toBeNull();
    expect(authAppBrandFor("/home", undefined)).toBeNull();
  });
});
