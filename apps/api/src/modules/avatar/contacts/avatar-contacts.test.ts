import { describe, expect, it, vi } from "vitest";
import { OFF_PROVIDER } from "./avatar-contact-provider";
import {
  FICTION_MOBILES,
  createAvatarContactProvider,
  createSimulatedAvatarContacts,
  releaserFor,
  resolveAvatarContactsDriver,
} from "./simulated-avatar-contacts";

const AU = { userId: "u-1", region: "AU" as const, avatarName: "Brave Otter" };

describe("resolveAvatarContactsDriver", () => {
  it("simulates by default outside production, and can be switched off", () => {
    expect(resolveAvatarContactsDriver({})).toBe("simulated");
    expect(resolveAvatarContactsDriver({ APP_ENV: "staging" })).toBe("simulated");
    expect(resolveAvatarContactsDriver({ AVATAR_CONTACTS_DRIVER: "off" })).toBe("off");
  });

  it("refuses an unknown driver, and the simulation in production", () => {
    expect(() => resolveAvatarContactsDriver({ AVATAR_CONTACTS_DRIVER: "twilio" })).toThrow();
    expect(() =>
      resolveAvatarContactsDriver({ AVATAR_CONTACTS_DRIVER: "simulated", APP_ENV: "production" }),
    ).toThrow(/production/);
    expect(resolveAvatarContactsDriver({ APP_ENV: "production" })).toBe("off");
  });

  it("builds the provider the driver names", () => {
    expect(createAvatarContactProvider("off")).toBe(OFF_PROVIDER);
    expect(createAvatarContactProvider("simulated").id).toBe("simulated");
  });
});

describe("the off provider", () => {
  it("issues nothing", async () => {
    expect(await OFF_PROVIDER.issuePhone(AU)).toEqual({ ok: false, reason: "unsupported" });
    expect(await OFF_PROVIDER.issuePoBox(AU)).toEqual({ ok: false, reason: "unsupported" });
  });

  it("takes no inbound messages", async () => {
    expect(await OFF_PROVIDER.receiveInbound({ ...INBOUND })).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });
});

const INBOUND = {
  userId: "u-1",
  region: "AU" as const,
  channel: "text" as const,
  senderLabel: "Demo Cafe",
  subject: "",
  body: "Your free coffee is ready.",
};

describe("the simulated provider's inbound seam", () => {
  it("answers a draft marked as demo, in either region and for both channels", async () => {
    const provider = createSimulatedAvatarContacts();
    for (const region of ["AU", "ID"] as const) {
      for (const channel of ["text", "post"] as const) {
        const result = await provider.receiveInbound({ ...INBOUND, region, channel });
        expect(result).toEqual({
          ok: true,
          draft: {
            channel,
            senderLabel: "Demo Cafe",
            subject: "",
            body: "Your free coffee is ready.",
            simulated: true,
          },
        });
      }
    }
  });

  it("keeps one provider id, so a demo item can never look like a second provider's", () => {
    expect(createSimulatedAvatarContacts().id).toBe("simulated");
    expect(createSimulatedAvatarContacts().simulated).toBe(true);
  });
});

describe("the simulated provider", () => {
  it("issues an AU phone only from ACMA's fiction numbers, the same one each time", async () => {
    const provider = createSimulatedAvatarContacts();
    const first = await provider.issuePhone(AU);
    const second = await provider.issuePhone(AU);
    expect(first.ok && FICTION_MOBILES.includes(first.contact.value)).toBe(true);
    expect(first.ok && second.ok && first.contact.value === second.contact.value).toBe(true);
    expect(first.ok && second.ok && first.contact.providerRef !== second.contact.providerRef).toBe(
      true,
    );
  });

  it("has no demo phone for Indonesia", async () => {
    const provider = createSimulatedAvatarContacts();
    expect(await provider.issuePhone({ ...AU, region: "ID" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });

  it("marks every P.O. Box as a demo, in the region's own words", async () => {
    const provider = createSimulatedAvatarContacts();
    const au = await provider.issuePoBox(AU);
    const id = await provider.issuePoBox({ ...AU, region: "ID" });
    expect(au.ok && au.contact.value).toMatch(/^PO Box \d{4} \(demo\), Sydney NSW 2001$/);
    expect(id.ok && id.contact.value).toMatch(/^Kotak Pos \d{4} \(demo\), Jakarta 10000$/);
  });

  it("forgets a released handle, and releasing an unknown one is fine", async () => {
    const provider = createSimulatedAvatarContacts();
    const issued = await provider.issuePoBox(AU);
    if (!issued.ok) throw new Error("expected an issue");
    await provider.release({ kind: "po_box", providerRef: issued.contact.providerRef });
    expect(provider.issued.size).toBe(0);
    await expect(provider.release({ kind: "phone", providerRef: "unknown" })).resolves.toBe(
      undefined,
    );
  });
});

describe("releaserFor", () => {
  it("sends a release to the provider that issued it", async () => {
    const provider = createSimulatedAvatarContacts();
    const release = vi.spyOn(provider, "release");
    await releaserFor(provider)({ kind: "phone", provider: "simulated", providerRef: "r1" });
    expect(release).toHaveBeenCalledWith({
      kind: "phone",
      provider: "simulated",
      providerRef: "r1",
    });
  });

  it("lets demo handles go after the driver is switched off", async () => {
    await expect(
      releaserFor(OFF_PROVIDER)({ kind: "po_box", provider: "simulated", providerRef: "r1" }),
    ).resolves.toBe(undefined);
  });

  it("refuses a handle from a provider this server does not know, so the deletion retries", async () => {
    await expect(
      releaserFor(OFF_PROVIDER)({ kind: "phone", provider: "acme-tel", providerRef: "r1" }),
    ).rejects.toThrow(/acme-tel/);
  });
});
