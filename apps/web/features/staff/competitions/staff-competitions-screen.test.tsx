import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompetitionAudit } from "@yourtal/contracts/competition/competition";
import type {
  StaffCompetition,
  StaffCompetitionList,
} from "@yourtal/contracts/competition/god-draw";
import type { StaffRole } from "@yourtal/contracts/staff/session";
import enStaff from "@/messages/en-AU/staff.json";
import idStaff from "@/messages/id-ID/staff.json";
import { staffCompetitionErrorKey } from "./competition-errors";
import { StaffCompetitionsScreen } from "./staff-competitions-screen";
import {
  createGodDrawAction,
  drawGodDrawAction,
  setCompetitionPermitAction,
} from "./staff-competitions-actions";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("./staff-competitions-actions", () => ({
  setCompetitionPermitAction: vi.fn(),
  createGodDrawAction: vi.fn(),
  drawGodDrawAction: vi.fn(),
}));

type Locale = "en-AU" | "id-ID";

function intl(ui: ReactElement, locale: Locale = "en-AU") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={{ staff: locale === "en-AU" ? enStaff : idStaff }}
    >
      {ui}
    </NextIntlClientProvider>,
  );
}

const NOW = Date.parse("2026-12-10T00:00:00.000Z");
const HEX_A = "a".repeat(64);
const HEX_B = "b".repeat(64);
const BIZ = "11111111-1111-4111-8111-111111111111";
const GOD_BIZ = "22222222-2222-4222-8222-222222222222";

const competition = (overrides: Partial<StaffCompetition> = {}): StaffCompetition => ({
  competitionId: "33333333-3333-4333-8333-333333333333",
  region: "AU",
  jurisdiction: "NSW",
  promoter: "business",
  mode: "permitted",
  title: "Summer giveaway",
  prizeTitle: "Coffee hamper",
  prizeDescription: "",
  prizeValidDays: 30,
  prizeHandoverMethods: ["counter"],
  terms: "Terms that are long enough to read.",
  opensAt: "2026-12-01T00:00:00.000Z",
  closesAt: "2026-12-30T00:00:00.000Z",
  state: "open",
  seedCommitment: HEX_A,
  entryCount: 12,
  draw: null,
  winner: null,
  businessId: BIZ,
  businessName: "Bright Brews",
  ...overrides,
});

const closedGod = competition({
  competitionId: "44444444-4444-4444-8444-444444444444",
  promoter: "god",
  mode: "staging_simulation",
  jurisdiction: "VIC",
  title: "GOD draw Victoria",
  closesAt: "2026-12-05T00:00:00.000Z",
  businessId: GOD_BIZ,
  businessName: "GOD",
});

const list = (godEnabled: boolean, rows = [competition(), closedGod]): StaffCompetitionList => ({
  competitions: rows,
  godDraw: { enabled: godEnabled },
});

const show = (
  roles: StaffRole[],
  data: StaffCompetitionList,
  audit?: CompetitionAudit | null,
  locale: Locale = "en-AU",
) => intl(<StaffCompetitionsScreen list={data} roles={roles} audit={audit} now={NOW} />, locale);

const AUDIT: CompetitionAudit = {
  competition: competition({
    state: "drawn",
    draw: {
      algorithm: "hmac-sha256(seed, competitionId:entriesDigest) mod n, v1",
      seed: HEX_A,
      entriesDigest: HEX_B,
      entryCount: 12,
      winnerIndex: 7,
      drawnAt: "2026-12-31T01:00:00.000Z",
    },
  }),
  businessId: BIZ,
  rows: [
    {
      action: "created",
      actorKind: "business_user",
      actorRef: "user-1",
      detail: {},
      at: "2026-12-01T00:00:00.000Z",
    },
    {
      action: "drawn",
      actorKind: "business_user",
      actorRef: "user-1",
      detail: { entryCount: 12 },
      at: "2026-12-31T01:00:00.000Z",
    },
  ],
};

beforeEach(() => {
  vi.mocked(setCompetitionPermitAction).mockReset();
  vi.mocked(createGodDrawAction).mockReset();
  vi.mocked(drawGodDrawAction).mockReset();
  refresh.mockReset();
});

describe("the list", () => {
  it("shows each competition with its business, mode, state, entries and the GOD marker", () => {
    show(["ops"], list(false));
    const table = screen.getAllByRole("table", { hidden: true })[0]!;
    expect(table.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(within(table).getByText("Bright Brews")).toBeInTheDocument();
    expect(within(table).getByText("Permitted")).toBeInTheDocument();
    expect(within(table).getByText("Demo (no permit)")).toBeInTheDocument();
    expect(within(table).getByText("Closed, not drawn yet")).toBeInTheDocument();
    expect(within(table).getByText("Open")).toBeInTheDocument();
    expect(within(table).getAllByText("12").length).toBeGreaterThan(0);
    // Only the GOD row carries the marker.
    expect(within(table).getAllByText("GOD's draw")).toHaveLength(1);
    expect(within(table).getByText("Victoria (VIC)")).toBeInTheDocument();
  });

  it("links each row to its audit trail", () => {
    show(["ops"], list(false));
    const link = screen.getAllByRole("link", { name: "Summer giveaway: open audit trail" })[0]!;
    expect(link).toHaveAttribute(
      "href",
      "/staff/competitions?competition=33333333-3333-4333-8333-333333333333",
    );
  });

  it("shows an empty state when there are none", () => {
    show(["ops"], list(false, []));
    expect(screen.getByText("No competitions yet")).toBeInTheDocument();
  });
});

describe("the audit view", () => {
  it("shows the seed commitment, the draw record and the audit rows in order", () => {
    show(["ops"], list(false), AUDIT);
    const section = screen.getByRole("region", { name: "Audit trail: Summer giveaway" });
    expect(within(section).getByText("Seed commitment")).toBeInTheDocument();
    expect(within(section).getAllByText(HEX_A).length).toBeGreaterThan(0);
    expect(within(section).getByText(HEX_B)).toBeInTheDocument();
    expect(within(section).getByText("Winner index (counting from 0)")).toBeInTheDocument();
    expect(within(section).getByText("7")).toBeInTheDocument();
    const table = within(section).getAllByRole("table", { hidden: true })[0]!;
    const rows = [...table.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Created");
    expect(rows[1]).toContain("Drawn");
    expect(rows[1]).toContain('{"entryCount":12}');
  });

  it("says so when the draw has not run, and when the competition is not found", () => {
    const { unmount } = show(["ops"], list(false), {
      ...AUDIT,
      competition: competition(),
    });
    expect(screen.getByText("Not drawn yet.")).toBeInTheDocument();
    unmount();
    show(["ops"], list(false), null);
    expect(screen.getByText("That competition could not be found.")).toBeInTheDocument();
  });
});

describe("role and flag gating", () => {
  it("offers the permit form to admins only", () => {
    const { unmount } = show(["ops"], list(true));
    expect(screen.queryByRole("heading", { name: "Permits" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Permit number")).not.toBeInTheDocument();
    unmount();
    show(["admin"], list(false));
    expect(screen.getByRole("heading", { name: "Permits" })).toBeInTheDocument();
    expect(screen.getByLabelText("Business ID")).toBeInTheDocument();
    expect(screen.getByLabelText("Permit number")).toBeInTheDocument();
  });

  it("shows GOD's draw actions only to an admin while the flag is on", () => {
    show(["admin"], list(true));
    expect(screen.getByRole("heading", { name: "GOD's draw" })).toBeInTheDocument();
    expect(screen.getByText(/The prize is an example only/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create GOD draw" })).toBeInTheDocument();
    // Only the closed, undrawn GOD draw can be drawn (table and card both render).
    const draws = screen.getAllByRole("button", { name: "Draw now: GOD draw Victoria" });
    expect(draws.length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Draw now: Summer giveaway/ })).toBeNull();
  });

  it("hides GOD's draw actions when the flag is off", () => {
    show(["admin"], list(false));
    expect(screen.queryByRole("heading", { name: "GOD's draw" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create GOD draw" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Draw now/ })).not.toBeInTheDocument();
  });

  it("hides GOD's draw actions from ops even with the flag on", () => {
    show(["ops"], list(true));
    expect(screen.queryByRole("button", { name: "Create GOD draw" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Draw now/ })).not.toBeInTheDocument();
  });
});

describe("the actions and their errors", () => {
  it("sends a granted permit with its number and refreshes", async () => {
    vi.mocked(setCompetitionPermitAction).mockResolvedValue({ ok: true });
    show(["admin"], list(false));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Business ID"), BIZ);
    await user.type(screen.getByLabelText("Permit number"), "NSW-123");
    await user.click(screen.getByRole("button", { name: "Save permit" }));
    await waitFor(() =>
      expect(setCompetitionPermitAction).toHaveBeenCalledWith({
        businessId: BIZ,
        jurisdiction: "NSW",
        status: "granted",
        permitRef: "NSW-123",
      }),
    );
    expect(await screen.findByText("The permit was saved.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("will not send a granted permit without its number", async () => {
    show(["admin"], list(false));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Business ID"), BIZ);
    await user.click(screen.getByRole("button", { name: "Save permit" }));
    expect(setCompetitionPermitAction).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("A granted permit also needs");
  });

  it("words a refused permit in plain staff language", async () => {
    vi.mocked(setCompetitionPermitAction).mockResolvedValue({
      ok: false,
      errorKey: "competition_jurisdiction_region",
    });
    show(["admin"], list(false));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Business ID"), BIZ);
    await user.type(screen.getByLabelText("Permit number"), "X-1");
    await user.click(screen.getByRole("button", { name: "Save permit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That state or country is not in the business's region.",
    );
  });

  it("words a repeat draw as already drawn", async () => {
    vi.mocked(drawGodDrawAction).mockResolvedValue({
      ok: false,
      errorKey: "competition_already_drawn",
    });
    show(["admin"], list(true));
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Draw now: GOD draw Victoria" })[0]!);
    expect(drawGodDrawAction).toHaveBeenCalledWith("44444444-4444-4444-8444-444444444444");
    expect((await screen.findAllByRole("alert"))[0]).toHaveTextContent(
      "This competition has already been drawn.",
    );
  });

  it("checks the GOD draw form before sending it", async () => {
    show(["admin"], list(true));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Create GOD draw" }));
    expect(createGodDrawAction).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Check the highlighted fields.");
  });

  it("maps API codes to staff messages, and the rest to the generic one", () => {
    const http = (status: number, code: string) =>
      ({ kind: "http", status, code, message: code }) as const;
    expect(staffCompetitionErrorKey(http(404, "god_draw_off"))).toBe("god_draw_off");
    expect(staffCompetitionErrorKey(http(409, "god_draw_already_open"))).toBe(
      "god_draw_already_open",
    );
    expect(staffCompetitionErrorKey(http(403, "competitions_not_permitted"))).toBe(
      "competitions_not_permitted",
    );
    expect(staffCompetitionErrorKey(http(403, "forbidden"))).toBe("forbidden");
    expect(staffCompetitionErrorKey(http(500, "boom"))).toBe("failed");
    expect(staffCompetitionErrorKey({ kind: "network", message: "down" })).toBe("failed");
  });
});

describe("Bahasa Indonesia", () => {
  it("reads in id-ID", () => {
    show(["admin"], list(true), AUDIT, "id-ID");
    expect(screen.getByRole("heading", { name: "Kompetisi" })).toBeInTheDocument();
    expect(screen.getAllByText("Demo (tanpa izin)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Undian GOD").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Buat undian GOD" })).toBeInTheDocument();
  });
});
