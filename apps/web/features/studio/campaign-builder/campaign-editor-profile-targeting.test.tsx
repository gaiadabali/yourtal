import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { AudienceEstimate } from "@yourtal/contracts/profile/api";
import enProfile from "@/messages/en-AU/profileLevels.json";
import { CampaignEditorProfileTargeting } from "./campaign-editor-profile-targeting";
import type { CampaignEditorProfileTargetingProps } from "./campaign-editor-profile-targeting";

function estimateOf(estimate: AudienceEstimate) {
  return vi.fn().mockResolvedValue({ ok: true, data: estimate });
}

function renderPicker(props: Partial<CampaignEditorProfileTargetingProps> = {}) {
  const onChange = vi.fn();
  render(
    <NextIntlClientProvider locale="en-AU" messages={{ profileLevels: enProfile }}>
      <CampaignEditorProfileTargeting
        occupations={[]}
        spendCategories={[]}
        districts={[]}
        onChange={onChange}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return onChange;
}

describe("CampaignEditorProfileTargeting", () => {
  it("toggles occupation and spending groups, keeping the list's own order", async () => {
    const user = userEvent.setup();
    const onChange = renderPicker({ occupations: ["sales"], spendCategories: ["travel"] });
    expect(screen.getByRole("button", { name: "Sales" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Managers" }));
    expect(onChange).toHaveBeenLastCalledWith({ targetOccupations: ["managers", "sales"] });
    await user.click(screen.getByRole("button", { name: "Travel" }));
    expect(onChange).toHaveBeenLastCalledWith({ targetSpendCategories: [] });
    await user.click(screen.getByRole("button", { name: "Groceries" }));
    expect(onChange).toHaveBeenLastCalledWith({ targetSpendCategories: ["groceries", "travel"] });
  });

  it("asks for the estimate with the picks and districts, and shows the count", async () => {
    const fetchEstimate = estimateOf({ reach: 1240, belowFloor: false, floor: 10 });
    renderPicker({
      occupations: ["sales"],
      spendCategories: ["travel"],
      districts: ["2000"],
      fetchEstimate,
    });
    expect(await screen.findByText(/About 1,240 members/)).toBeVisible();
    expect(fetchEstimate).toHaveBeenCalledWith({
      occupations: ["sales"],
      spend: ["travel"],
      districts: ["2000"],
    });
  });

  it("says 'fewer than' and never shows the small number below the floor", async () => {
    renderPicker({ fetchEstimate: estimateOf({ reach: 3, belowFloor: true, floor: 10 }) });
    const box = await screen.findByTestId("audience-estimate");
    expect(await screen.findByText(/Fewer than 10 members/)).toBeVisible();
    expect(box).not.toHaveTextContent(/\b3\b/);
  });

  it("says so when the estimate cannot be had", async () => {
    renderPicker({
      fetchEstimate: vi.fn().mockResolvedValue({
        ok: false,
        error: { kind: "network", message: "down" },
      }),
    });
    expect(await screen.findByText("The estimate isn't available right now.")).toBeVisible();
  });

  it("shows no estimate where there is nothing to ask", () => {
    renderPicker();
    expect(screen.queryByTestId("audience-estimate")).toBeNull();
  });

  it("locks the groups when the campaign can't be edited", () => {
    renderPicker({ disabled: true });
    expect(screen.getByRole("button", { name: "Managers" })).toBeDisabled();
  });
});
