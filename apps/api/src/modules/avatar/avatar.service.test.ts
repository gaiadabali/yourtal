import { describe, expect, it, vi } from "vitest";
import {
  AVATAR_NAME_PATTERN,
  avatarSchema,
  toBusinessFacingMember,
} from "@yourtal/contracts/avatar/avatar";
import {
  AvatarService,
  REAL_CONTACT_PROVIDER_IDS,
  isSimulatedContactProvider,
} from "./avatar.service";
import type { AvatarPerson } from "./avatar.service";
import { OFF_PROVIDER } from "./contacts/avatar-contact-provider";
import type { AvatarContactProvider } from "./contacts/avatar-contact-provider";
import {
  FICTION_MOBILES,
  createSimulatedAvatarContacts,
} from "./contacts/simulated-avatar-contacts";
import { MemoryAvatarStore } from "./testing/memory-avatar-store";
import { generateAvatarName } from "./naming/avatar-name";

const ADULT: AvatarPerson = { userId: "u-adult", region: "AU", adult: true, onHold: false };
const NOT_ADULT: AvatarPerson = { userId: "u-legacy", region: "AU", adult: false, onHold: false };
const ID_ADULT: AvatarPerson = { userId: "u-id", region: "ID", adult: true, onHold: false };

function setup(provider: AvatarContactProvider = OFF_PROVIDER, start = "2026-12-04T00:00:00Z") {
  const store = new MemoryAvatarStore();
  let now = new Date(start);
  const service = new AvatarService({ store, provider, now: () => now });
  return {
    store,
    service,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

const HOUR = 60 * 60 * 1000;

describe("AvatarService.ensure", () => {
  it("gives a new member a generated name, once", async () => {
    const { service, store } = setup();
    const first = await service.ensure(ADULT);
    expect(first.name).toMatch(AVATAR_NAME_PATTERN);
    expect((await service.ensure(ADULT)).name).toBe(first.name);
    expect(store.rows.size).toBe(1);
  });

  it("moves on to another name when one is taken", async () => {
    const store = new MemoryAvatarStore();
    const firstDraw = generateAvatarName({ random: () => 0 });
    await store.insert("someone-else", "AU", firstDraw);
    const draws = [0, 0, 1, 1];
    let at = 0;
    const service = new AvatarService({
      store,
      provider: OFF_PROVIDER,
      random: (max) => (draws[at++] ?? 2) % max,
    });
    const record = await service.ensure(ADULT);
    expect(record.name).toMatch(AVATAR_NAME_PATTERN);
    expect(record.name).not.toBe(firstDraw);
    expect(at).toBeGreaterThan(2);
  });

  it("issues no contacts while the provider is off: the slots wait", async () => {
    const { service } = setup();
    const avatar = await service.view(ADULT);
    expect(avatar.phone).toEqual({ state: "not_issued" });
    expect(avatar.poBox).toEqual({ state: "not_issued" });
  });

  it("issues simulated contacts to an adult, marked simulated", async () => {
    const { service } = setup(createSimulatedAvatarContacts());
    const avatar = await service.view(ADULT);
    expect(avatar.phone).toMatchObject({ state: "issued", simulated: true });
    expect(avatar.phone.state === "issued" && FICTION_MOBILES.includes(avatar.phone.value)).toBe(
      true,
    );
    expect(avatar.poBox).toMatchObject({ state: "issued", simulated: true });
    expect(avatar.poBox.state === "issued" && avatar.poBox.value).toContain("(demo)");
  });

  it("issues a person with no adult standing a name but no contacts, and says they are not allowed", async () => {
    const provider = createSimulatedAvatarContacts();
    const issuePhone = vi.spyOn(provider, "issuePhone");
    const { service } = setup(provider);
    const avatar = await service.view(NOT_ADULT);
    expect(avatar.name).toMatch(AVATAR_NAME_PATTERN);
    expect(avatar.email).toEqual({ state: "not_allowed" });
    expect(avatar.phone).toEqual({ state: "not_allowed" });
    expect(avatar.poBox).toEqual({ state: "not_allowed" });
    expect(issuePhone).not.toHaveBeenCalled();
  });

  it("issues nothing new to an account on hold", async () => {
    const provider = createSimulatedAvatarContacts();
    const { service } = setup(provider);
    const avatar = await service.view({ ...ADULT, onHold: true });
    expect(avatar.phone).toEqual({ state: "not_issued" });
    expect(provider.issued.size).toBe(0);
  });

  it("leaves a slot empty where the provider has nothing for the region", async () => {
    const { service } = setup(createSimulatedAvatarContacts());
    const avatar = await service.view(ID_ADULT);
    expect(avatar.phone).toEqual({ state: "not_issued" });
    expect(avatar.poBox).toMatchObject({ state: "issued" });
  });

  it("gives a spare handle back when another call filled the slot first", async () => {
    const provider = createSimulatedAvatarContacts();
    const { service, store } = setup(provider);
    await service.ensure({ ...ADULT, adult: false });
    // Someone else's issue lands between our issue and our write.
    const original = store.setContacts.bind(store);
    vi.spyOn(store, "setContacts").mockImplementationOnce(async (userId, contacts) => {
      await original(userId, {
        provider: "simulated",
        phone: { value: "+61491570006", providerRef: "first-phone" },
        poBox: { value: "PO Box 1 (demo)", providerRef: "first-box" },
      });
      await original(userId, contacts);
    });
    const release = vi.spyOn(provider, "release");
    await service.ensure(ADULT);
    expect(release).toHaveBeenCalledTimes(2);
  });
});

describe("AvatarService.view", () => {
  it("shows the Spambank address as the avatar's email", async () => {
    const { service, store } = setup();
    store.emails.set(ADULT.userId, "braveotter@yourtal.gaiada.com");
    const avatar = avatarSchema.parse(await service.view(ADULT));
    expect(avatar.email).toEqual({
      state: "issued",
      value: "braveotter@yourtal.gaiada.com",
      simulated: false,
    });
  });

  it("shows an adult without a mailbox an empty email slot", async () => {
    const { service } = setup();
    expect((await service.view(ADULT)).email).toEqual({ state: "not_issued" });
  });
});

describe("AvatarService contacts fail closed", () => {
  it("treats a stored contact of an unknown provider as simulated, so a business gets null", async () => {
    const { service, store } = setup();
    await service.ensure(ADULT);
    await store.setContacts(ADULT.userId, {
      provider: "demo2",
      phone: { value: "+61491570006", providerRef: "p1" },
      poBox: { value: "PO Box 12 (demo2), Sydney NSW 2001", providerRef: "b1" },
    });
    const avatar = await service.view(ADULT);
    expect(avatar.phone).toMatchObject({ state: "issued", simulated: true });
    expect(avatar.poBox).toMatchObject({ state: "issued", simulated: true });
    expect(toBusinessFacingMember(avatar)).toMatchObject({ avatarPhone: null, avatarPoBox: null });
  });

  it("lists no real provider today", () => {
    expect(REAL_CONTACT_PROVIDER_IDS.size).toBe(0);
  });
});

describe("AvatarService.regenerate", () => {
  it("changes the name and counts down from three", async () => {
    const { service } = setup();
    const before = await service.view(ADULT);
    expect(before.regenerations).toEqual({ remaining: 3, resetsAt: null });

    const outcome = await service.regenerate(ADULT);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.avatar.name).not.toBe(before.name);
    expect(outcome.avatar.name).toMatch(AVATAR_NAME_PATTERN);
    expect(outcome.avatar.regenerations).toEqual({
      remaining: 2,
      resetsAt: "2026-12-05T00:00:00.000Z",
    });
    expect((await service.view(ADULT)).name).toBe(outcome.avatar.name);
  });

  it("refuses a fourth change within 24 hours, then allows it once the day has passed", async () => {
    const { service, advance } = setup();
    for (let i = 0; i < 3; i += 1) {
      expect((await service.regenerate(ADULT)).ok).toBe(true);
      advance(HOUR);
    }
    expect(await service.regenerate(ADULT)).toEqual({
      ok: false,
      code: "avatar_regeneration_limit",
      resetsAt: "2026-12-05T00:00:00.000Z",
    });
    advance(21 * HOUR);
    const again = await service.regenerate(ADULT);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.avatar.regenerations.remaining).toBe(2);
  });

  it("retires the old name for ever: nobody can be given it again", async () => {
    const { service, store } = setup();
    const old = (await service.ensure(ADULT)).name;
    await service.regenerate(ADULT);
    expect(await store.insert("next-member", "AU", old)).toBe("name_taken");
  });

  it("never issues a retired name to a new member", async () => {
    const store = new MemoryAvatarStore();
    const firstDraw = generateAvatarName({ random: () => 0 });
    store.retired.add(firstDraw.toLowerCase().replaceAll(" ", ""));
    const draws = [0, 0, 1, 1];
    let at = 0;
    const service = new AvatarService({
      store,
      provider: OFF_PROVIDER,
      random: (max) => (draws[at++] ?? 2) % max,
    });
    expect((await service.ensure(ADULT)).name).not.toBe(firstDraw);
  });

  it("keeps issued contacts across a name change", async () => {
    const { service } = setup(createSimulatedAvatarContacts());
    const before = await service.view(ADULT);
    const outcome = await service.regenerate(ADULT);
    expect(outcome.ok && outcome.avatar.phone).toEqual(before.phone);
  });
});

describe("isSimulatedContactProvider", () => {
  it("fails closed: only a provider on the real list is real, and no provider means demo", () => {
    expect(isSimulatedContactProvider("simulated")).toBe(true);
    expect(isSimulatedContactProvider("some-new-vendor")).toBe(true);
    expect(isSimulatedContactProvider(null)).toBe(true);
    expect(REAL_CONTACT_PROVIDER_IDS.size).toBe(0);
  });
});
