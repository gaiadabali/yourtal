import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { Avatar } from "@yourtal/contracts/avatar/avatar";
import enAU from "@/messages/en-AU/avatar.json";
import idID from "@/messages/id-ID/avatar.json";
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

const TEEN: Avatar = {
  ...ADULT,
  email: { state: "not_allowed" },
  phone: { state: "not_allowed" },
  poBox: { state: "not_allowed" },
};

function renderCard(avatar: Avatar, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      timeZone="Australia/Sydney"
      messages={{ avatar: locale === "en-AU" ? enAU : idID }}
    >
      <AvatarCard initialAvatar={avatar} />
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

  it("offers no text field for the name: only a new generated one", () => {
    renderCard(ADULT);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Get a new name" })).toBeEnabled();
  });

  it("tells a teen the contacts are not available", () => {
    renderCard(TEEN);
    expect(screen.getAllByText("Not available on teen accounts")).toHaveLength(3);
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

  it("reads in Bahasa Indonesia", () => {
    renderCard(TEEN, "id-ID");
    expect(screen.getByRole("heading", { name: "Avatarmu" })).toBeInTheDocument();
    expect(screen.getAllByText("Tidak tersedia untuk akun remaja")).toHaveLength(3);
  });
});
