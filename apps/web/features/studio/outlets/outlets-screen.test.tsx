import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { StudioOutlet } from "@yourtal/contracts/reward/studio-outlet";
import {
  fetchAreaPlacesAction,
  fetchAreaStatesAction,
  fetchAreaSummariesAction,
} from "@/features/areas/area-actions";
import { createOutletAction, updateOutletAction } from "./outlets-actions";
import { OutletsScreen, type OutletsScreenProps } from "./outlets-screen";
import { StudioOutletsIntl } from "./outlets-test-i18n";
import { bpsFromPercent, worthAmount } from "./outlet-worth";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("./outlets-actions", () => ({ createOutletAction: vi.fn(), updateOutletAction: vi.fn() }));
vi.mock("@/features/areas/area-actions", () => ({
  fetchAreaStatesAction: vi.fn(),
  fetchAreaPlacesAction: vi.fn(),
  fetchAreaSummariesAction: vi.fn(),
}));
const create = vi.mocked(createOutletAction);
const update = vi.mocked(updateOutletAction);

const BUSINESS = "b0000000-0000-4000-8000-000000000001";

function outlet(overrides: Partial<StudioOutlet> = {}): StudioOutlet {
  return {
    outletId: "00000000-0000-4000-8000-000000000301",
    name: "Corner kiosk",
    district: "2046",
    upliftBps: 5_000,
    active: true,
    createdAt: "2026-12-10T01:00:00.000Z",
    ...overrides,
  };
}

function mount(props: Partial<OutletsScreenProps> = {}, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <StudioOutletsIntl locale={locale}>
      <OutletsScreen available australian outlets={[]} businessId={BUSINESS} canEdit {...props} />
    </StudioOutletsIntl>,
  );
}

beforeEach(() => {
  refresh.mockReset();
  create.mockReset();
  update.mockReset();
  vi.mocked(fetchAreaStatesAction)
    .mockReset()
    .mockResolvedValue({
      ok: true,
      data: { region: "AU", states: [{ code: "NSW", name: "New South Wales", placeCount: 1 }] },
    });
  vi.mocked(fetchAreaPlacesAction)
    .mockReset()
    .mockResolvedValue({
      ok: true,
      data: {
        region: "AU",
        state: { code: "NSW", name: "New South Wales" },
        places: [{ name: "Abbotsford", postcode: "2046" }],
      },
    });
  vi.mocked(fetchAreaSummariesAction)
    .mockReset()
    .mockResolvedValue({
      ok: true,
      data: {
        region: "AU",
        areas: [{ postcode: "2046", names: ["Abbotsford"], moreCount: 0, states: ["NSW"] }],
      },
    });
});

describe("outlet worth", () => {
  it("works out what a dollar is worth up to, from the rate", () => {
    expect(worthAmount(0)).toBe("AUD $1.00");
    expect(worthAmount(5_000)).toBe("AUD $1.50");
    expect(worthAmount(10_000)).toBe("AUD $2.00");
    expect(bpsFromPercent("50")).toBe(5_000);
    expect(bpsFromPercent("12.5")).toBe(1_250);
    expect(bpsFromPercent("100.01")).toBeNull();
    expect(bpsFromPercent("-1")).toBeNull();
    expect(bpsFromPercent("")).toBeNull();
  });
});

describe("OutletsScreen", () => {
  it("says plainly that outlets are not switched on, with no list or add button", () => {
    mount({ available: false });
    expect(screen.getByText("Partner outlets are not switched on yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add an outlet" })).not.toBeInTheDocument();
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument();
  });

  it("says so for a business outside Australia", () => {
    mount({ australian: false });
    expect(
      screen.getByText("Partner outlets are only available to Australian businesses."),
    ).toBeInTheDocument();
  });

  it("explains an empty list", () => {
    mount();
    expect(screen.getByRole("heading", { name: "No outlets yet" })).toBeInTheDocument();
  });

  it("lists each outlet with its district, what a dollar is worth and its state", async () => {
    mount({
      outlets: [
        outlet(),
        outlet({ outletId: "x2", name: "Pier stall", upliftBps: 10_000, active: false }),
      ],
    });
    const rows = screen.getAllByTestId("studio-outlet");
    expect(within(rows[0]!).getByRole("heading", { name: "Corner kiosk" })).toBeInTheDocument();
    expect(within(rows[0]!).getByText("AUD $1 worth up to AUD $1.50")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Active")).toBeInTheDocument();
    expect(await within(rows[0]!).findByText("Abbotsford 2046")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("AUD $1 worth up to AUD $2.00")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Off")).toBeInTheDocument();
  });

  it("shows a viewer who cannot edit no buttons", () => {
    mount({ outlets: [outlet()], canEdit: false });
    expect(screen.queryByRole("button", { name: "Add an outlet" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch off" })).not.toBeInTheDocument();
  });

  it("switches an outlet off and refreshes", async () => {
    const user = userEvent.setup();
    update.mockResolvedValue({ ok: true, value: outlet({ active: false }) });
    mount({ outlets: [outlet()] });
    await user.click(screen.getByRole("button", { name: "Switch off" }));
    expect(update).toHaveBeenCalledWith(BUSINESS, "00000000-0000-4000-8000-000000000301", {
      active: false,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("adds an outlet: name, a suburb from the list, a percentage, with the worth shown as it changes", async () => {
    const user = userEvent.setup();
    create.mockResolvedValue({ ok: true, value: outlet() });
    mount();
    await user.click(screen.getByRole("button", { name: "Add an outlet" }));
    await user.type(screen.getByLabelText("Outlet name"), "  Corner kiosk ");
    await user.click(await screen.findByRole("button", { name: "New South Wales" }));
    await user.click(await screen.findByRole("button", { name: "Abbotsford" }));
    expect(screen.getByText("Chosen: Abbotsford 2046")).toBeInTheDocument();
    const percent = screen.getByLabelText("Extra you add (%)");
    await user.clear(percent);
    await user.type(percent, "100");
    expect(screen.getByTestId("outlet-worth")).toHaveTextContent("AUD $1 worth up to AUD $2.00");
    await user.click(screen.getByRole("button", { name: "Save outlet" }));
    expect(create).toHaveBeenCalledWith(BUSINESS, {
      name: "Corner kiosk",
      district: "2046",
      upliftBps: 10_000,
      active: true,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("refuses a missing district or a percentage above 100 before asking the server", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Add an outlet" }));
    await user.type(screen.getByLabelText("Outlet name"), "Corner kiosk");
    await user.click(screen.getByRole("button", { name: "Save outlet" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Check the name, the district");
    const percent = screen.getByLabelText("Extra you add (%)");
    await user.clear(percent);
    await user.type(percent, "101");
    expect(screen.getByTestId("outlet-worth")).toBeEmptyDOMElement();
    expect(create).not.toHaveBeenCalled();
  });

  it("shows the server's name_taken in plain words and keeps the form", async () => {
    const user = userEvent.setup();
    create.mockResolvedValue({ ok: false, code: "name_taken" });
    mount({ outlets: [outlet()] });
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.clear(screen.getByLabelText("Outlet name"));
    await user.type(screen.getByLabelText("Outlet name"), "Pier stall");
    update.mockResolvedValue({ ok: false, code: "name_taken" });
    await user.click(await screen.findByRole("button", { name: "Save outlet" }));
    expect(
      await screen.findByText("You already have an outlet with that name."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Outlet name")).toHaveValue("Pier stall");
    expect(update).toHaveBeenCalledWith(BUSINESS, "00000000-0000-4000-8000-000000000301", {
      name: "Pier stall",
      district: "2046",
      upliftBps: 5_000,
      active: true,
    });
  });

  it("reads in Indonesian for an id-ID viewer", () => {
    mount({ outlets: [outlet()] }, "id-ID");
    expect(screen.getByText("AUD $1 bernilai hingga AUD $1.50")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tambah outlet" })).toBeInTheDocument();
  });

  it("puts extra sections under the list", () => {
    render(
      <StudioOutletsIntl>
        <OutletsScreen available australian outlets={[]} businessId={BUSINESS} canEdit>
          <p>Settlements go here</p>
        </OutletsScreen>
      </StudioOutletsIntl>,
    );
    expect(screen.getByText("Settlements go here")).toBeInTheDocument();
  });
});
