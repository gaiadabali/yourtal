import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { StudioHandover } from "@yourtal/contracts/reward/holding-handover";
import { HandoversScreen, type HandoversScreenProps } from "./handovers-screen";
import { StudioHandoversIntl } from "./handovers-test-i18n";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./handovers-actions", () => ({ markHandoverSentAction: vi.fn() }));
vi.mock("@/features/studio/avatar-message/avatar-message-actions", () => ({
  sendAvatarMessageAction: vi.fn(),
}));

const HANDOVER: StudioHandover = {
  holdingId: "00000000-0000-4000-8000-000000000201",
  itemTitle: "Free coffee",
  itemKind: "freebie",
  quantity: 1,
  source: "campaign",
  method: "post",
  state: "requested",
  avatar: { avatarName: "Brave Otter", avatarEmail: null, avatarPhone: null, avatarPoBox: null },
  addressIsDemo: true,
  requestedAt: "2026-12-08T12:00:00.000Z",
  sentAt: null,
  receivedAt: null,
};

function mount(props: Partial<HandoversScreenProps> = {}) {
  return render(
    <StudioHandoversIntl>
      <HandoversScreen
        available
        lists={{ to_send: [HANDOVER], sent: [], done: [] }}
        businessId="b0000000-0000-4000-8000-000000000001"
        canEdit
        {...props}
      />
    </StudioHandoversIntl>,
  );
}

describe("Message avatar on handovers", () => {
  it("is on each row while messaging is on", () => {
    mount({ messagesAvailable: true });
    expect(screen.getByRole("button", { name: "Message avatar: Brave Otter" })).toBeEnabled();
  });

  it("is hidden while messaging is off, which is the default", () => {
    mount();
    expect(screen.queryByRole("button", { name: /Message avatar/ })).not.toBeInTheDocument();
    mount({ messagesAvailable: false });
    expect(screen.queryByRole("button", { name: /Message avatar/ })).not.toBeInTheDocument();
  });

  it("is hidden from a role that may only look", () => {
    mount({ messagesAvailable: true, canEdit: false });
    expect(screen.queryByRole("button", { name: /Message avatar/ })).not.toBeInTheDocument();
  });
});
