import { describe, expect, it } from "vitest";
import type { FastifyRequest } from "fastify";
import { AvatarService } from "../../avatar/avatar.service";
import { OFF_PROVIDER } from "../../avatar/contacts/avatar-contact-provider";
import type { AvatarContactProvider } from "../../avatar/contacts/avatar-contact-provider";
import { createSimulatedAvatarContacts } from "../../avatar/contacts/simulated-avatar-contacts";
import { AvatarInboxService } from "../../avatar/inbox/avatar-inbox.service";
import { MemoryAvatarInboxStore } from "../../avatar/testing/memory-avatar-inbox-store";
import { MemoryAvatarStore } from "../../avatar/testing/memory-avatar-store";
import { StaffAvatarInboxController } from "./staff-avatar-inbox.controller";

const BODY = {
  userId: "u-1",
  channel: "text" as const,
  senderLabel: "Demo Cafe",
  subject: "",
  body: "Your free coffee is ready.",
};
const request = {} as FastifyRequest;

async function setup(provider: AvatarContactProvider, enabled = true) {
  const avatarStore = new MemoryAvatarStore();
  const avatars = new AvatarService({ store: avatarStore, provider });
  await avatars.ensure({ userId: "u-1", region: "AU", adult: true, onHold: false });
  const store = new MemoryAvatarInboxStore();
  const controller = new StaffAvatarInboxController(
    avatars,
    new AvatarInboxService(store),
    provider,
    enabled,
  );
  return { controller, store };
}

describe("StaffAvatarInboxController.simulate", () => {
  it("writes a demo item from the provider's draft, with source staff_tool", async () => {
    const { controller, store } = await setup(createSimulatedAvatarContacts());
    const made = await controller.simulate(request, BODY);
    expect(made).toMatchObject({ simulated: true });
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ userId: "u-1", simulated: true, source: "staff_tool" });
  });

  it("refuses with feature_off while AVATAR_INBOX is off, writing nothing", async () => {
    const { controller, store } = await setup(createSimulatedAvatarContacts(), false);
    await expect(controller.simulate(request, BODY)).rejects.toMatchObject({
      response: { code: "feature_off" },
      status: 409,
    });
    expect(store.rows).toHaveLength(0);
  });

  it("refuses with contacts_off when the provider is off", async () => {
    const { controller, store } = await setup(OFF_PROVIDER);
    await expect(controller.simulate(request, BODY)).rejects.toMatchObject({
      response: { code: "contacts_off" },
      status: 409,
    });
    expect(store.rows).toHaveLength(0);
  });

  it("never writes a demo item for a real provider", async () => {
    const real: AvatarContactProvider = {
      ...createSimulatedAvatarContacts(),
      id: "some-vendor",
      simulated: false,
    };
    const { controller, store } = await setup(real);
    await expect(controller.simulate(request, BODY)).rejects.toMatchObject({
      response: { code: "contacts_not_demo" },
      status: 409,
    });
    expect(store.rows).toHaveLength(0);
  });

  it("answers avatar_not_found for a member with no avatar", async () => {
    const { controller } = await setup(createSimulatedAvatarContacts());
    await expect(controller.simulate(request, { ...BODY, userId: "u-none" })).rejects.toMatchObject(
      { response: { code: "avatar_not_found" }, status: 404 },
    );
  });
});
