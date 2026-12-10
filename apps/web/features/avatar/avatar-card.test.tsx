import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { Avatar } from "@yourtal/contracts/avatar/avatar";
import enAU from "@/messages/en-AU/avatar.json";
import idID from "@/messages/id-ID/avatar.json";
import demoEn from "@/messages/en-AU/demo.json";
import demoId from "@/messages/id-ID/demo.json";
import { AvatarCard } from "./avatar-card";
import { regenerateAvatarNameAction } from "./avatar-actions";

vi.mock("./avatar-actions", () => ({ regenerateAvatarNameAction: vi.fn() }));

const ADULT: Avatar = {
  name: "Brave Otter",
  email: { state: "issued", value: "braveotter@yourtal.gaiada.com", simulated: false },
  phone: { state: "issued", value: "+61491570110", simulated: true },
  poBox: { state: "not_issued" },
  regenerations: { remaining: 3, resetsAt: null },
};

function renderCard(
  avatar: Avatar,
  locale: "en-AU" | "id-ID" = "en-AU",
  inbox?: { unread: number } | null,
) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      timeZone="Australia/Sydney"
      messages={
        locale === "en-AU" ? { avatar: enAU, demo: demoEn } : { avatar: idID, demo: demoId }
      }
    >
      <AvatarCard initialAvatar={avatar} inbox={inbox ?? null} />
    </NextIntlClientProvider>,
  );
}

describe("AvatarCard", () => {
  it("shows the avatar's name, email, a demo phone and an empty P.O. Box slot", () => {
    renderCard(ADULT);
    expect(screen.getByRole("heading", { name: "Your avatar" })).toBeInTheDocument();
    expect(screen.getByTestId("avatar-name")).toHaveTextContent("Brave Otter");
    expect(screen.getByText("braveotter@yourtal.gaiada.com")).toBeInTheDocument();
    expect(screen.getByText("+61491570110")).toBeInTheDocument();
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(screen.getByText("Not issued yet")).toBeInTheDocument();
    expect(screen.getByText("3 new names left today.")).toBeInTheDocument();
  });

  it("says in one plain line that the demo number and P.O. Box reach no one", () => {
    renderCard(ADULT);
    expect(
      screen.getByText(
        "Demo number and P.O. Box. Anything sent to them shows up in your avatar's inbox. Nothing reaches a real phone or box.",
      ),
    ).toBeInTheDocument();
  });

  it("shows no Demo badge or line when every contact is real", () => {
    renderCard({
      ...ADULT,
      phone: { state: "issued", value: "+61491570110", simulated: false },
    });
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    expect(screen.queryByText(/Demo number/)).not.toBeInTheDocument();
  });

  it("offers no text field for the name: only a new generated one", () => {
    renderCard(ADULT);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Get a new name" })).toBeEnabled();
  });

  it("points an adult without a mailbox to Mail", () => {
    renderCard({ ...ADULT, email: { state: "not_issued" } });
    expect(screen.getByRole("link", { name: "Go to Mail" })).toHaveAttribute("href", "/mail");
  });

  it("shows the new name after a change", async () => {
    vi.mocked(regenerateAvatarNameAction).mockResolvedValueOnce({
      ok: true,
      data: { ...ADULT, name: "Calm Wombat", regenerations: { remaining: 2, resetsAt: null } },
    });
    const user = userEvent.setup();
    renderCard(ADULT);
    await user.click(screen.getByRole("button", { name: "Get a new name" }));
    expect(await screen.findByText("Calm Wombat")).toBeInTheDocument();
    expect(screen.getByText("2 new names left today.")).toBeInTheDocument();
  });

  it("says when the next change is allowed once the day's three are used", async () => {
    vi.mocked(regenerateAvatarNameAction).mockResolvedValueOnce({
      ok: false,
      error: {
        kind: "http",
        status: 429,
        code: "avatar_regeneration_limit",
        message: "limit",
        details: { resetsAt: "2026-12-05T04:30:00Z" },
      },
    } as never);
    const user = userEvent.setup();
    renderCard(ADULT);
    await user.click(screen.getByRole("button", { name: "Get a new name" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You've had three new names today. You can get another from 3:30 pm.",
    );
  });

  it("disables the button when none are left", () => {
    renderCard({ ...ADULT, regenerations: { remaining: 0, resetsAt: "2026-12-05T04:30:00Z" } });
    expect(screen.getByRole("button", { name: "Get a new name" })).toBeDisabled();
    expect(screen.getByText(/No new names left today\. More from 3:30 pm\./)).toBeInTheDocument();
  });

  it("links to the inbox with the unread count only when the API says it is available", () => {
    renderCard(ADULT, "en-AU", { unread: 2 });
    expect(screen.getByRole("link", { name: /Open avatar inbox/ })).toHaveAttribute(
      "href",
      "/me/avatar-inbox",
    );
    expect(screen.getByText("2 unread")).toBeInTheDocument();
  });

  it("shows no inbox link while the inbox is off", () => {
    renderCard(ADULT);
    expect(screen.queryByRole("link", { name: /inbox/i })).not.toBeInTheDocument();
  });

  it("reads in Bahasa Indonesia", () => {
    renderCard(ADULT, "id-ID");
    expect(screen.getByRole("heading", { name: "Avatarmu" })).toBeInTheDocument();
    expect(screen.getByText("Belum tersedia")).toBeInTheDocument();
  });
});
