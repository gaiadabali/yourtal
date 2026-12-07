import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OPEN_TENDER } from "@/features/offers/offers-fixtures";
import { renderOffers } from "@/features/offers/offers-test-i18n";
import { postTenderAction } from "./tender-actions";
import { TenderPostForm } from "./tender-post-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("./tender-actions", () => ({ acceptOfferAction: vi.fn(), postTenderAction: vi.fn() }));
const post = vi.mocked(postTenderAction);

const CATEGORIES = ["food_drink", "sport_outdoors", "other"] as const;

function renderForm(currency: "AUD" | "IDR" = "AUD") {
  return renderOffers(
    <TenderPostForm currency={currency} categories={CATEGORIES} defaultDays={3} maxDays={14} />,
  );
}

beforeEach(() => {
  post.mockReset();
  push.mockReset();
});

describe("TenderPostForm", () => {
  it("defaults to closing in 3 days and offers the categories by name", () => {
    renderForm();
    expect(screen.getByLabelText("Closes in (days)")).toHaveValue(3);
    expect(screen.getByRole("option", { name: "Sport and outdoors" })).toBeInTheDocument();
  });

  it("turns dollars into cents and posts, then opens the tender", async () => {
    post.mockResolvedValue({ ok: true, value: OPEN_TENDER });
    renderForm();
    await userEvent.type(screen.getByLabelText("What do you want to buy?"), "Running shoes");
    await userEvent.selectOptions(screen.getByLabelText("Category"), "sport_outdoors");
    await userEvent.type(screen.getByLabelText("Budget from (AUD)"), "80");
    await userEvent.type(screen.getByLabelText("Budget up to (AUD)"), "150.50");
    await userEvent.type(screen.getByLabelText("Area (optional)"), "Bondi");
    await userEvent.click(screen.getByRole("button", { name: "Post tender" }));
    expect(post).toHaveBeenCalledWith({
      title: "Running shoes",
      category: "sport_outdoors",
      budgetMinMinor: 8000,
      budgetMaxMinor: 15050,
      closesInDays: 3,
      district: "Bondi",
    });
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith(`/tenders/${OPEN_TENDER.tenderId}`));
  });

  it("posts rupiah as whole units and leaves the area out when empty", async () => {
    post.mockResolvedValue({ ok: true, value: OPEN_TENDER });
    renderForm("IDR");
    await userEvent.type(screen.getByLabelText("What do you want to buy?"), "Sepatu lari");
    await userEvent.type(screen.getByLabelText("Budget from (IDR)"), "500000");
    await userEvent.type(screen.getByLabelText("Budget up to (IDR)"), "900.000");
    await userEvent.click(screen.getByRole("button", { name: "Post tender" }));
    expect(post).toHaveBeenCalledWith({
      title: "Sepatu lari",
      category: "food_drink",
      budgetMinMinor: 500000,
      budgetMaxMinor: 900000,
      closesInDays: 3,
    });
  });

  it("refuses a top below the bottom, a short title and too many days, without calling the API", async () => {
    renderForm();
    await userEvent.type(screen.getByLabelText("What do you want to buy?"), "ab");
    await userEvent.click(screen.getByRole("button", { name: "Post tender" }));
    expect(screen.getByText("Give it a short title, at least 3 characters.")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("What do you want to buy?"), "c");
    await userEvent.type(screen.getByLabelText("Budget from (AUD)"), "100");
    await userEvent.type(screen.getByLabelText("Budget up to (AUD)"), "50");
    await userEvent.click(screen.getByRole("button", { name: "Post tender" }));
    expect(
      screen.getByText("Enter a budget, with the top at least as high as the bottom."),
    ).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Budget up to (AUD)"));
    await userEvent.type(screen.getByLabelText("Budget up to (AUD)"), "200");
    await userEvent.clear(screen.getByLabelText("Closes in (days)"));
    await userEvent.type(screen.getByLabelText("Closes in (days)"), "15");
    await userEvent.click(screen.getByRole("button", { name: "Post tender" }));
    expect(screen.getByText("Choose between 1 and 14 days.")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("words the API's limit refusal", async () => {
    post.mockResolvedValue({ ok: false, code: "tender_limit_reached" });
    renderForm();
    await userEvent.type(screen.getByLabelText("What do you want to buy?"), "Running shoes");
    await userEvent.type(screen.getByLabelText("Budget from (AUD)"), "80");
    await userEvent.type(screen.getByLabelText("Budget up to (AUD)"), "150");
    await userEvent.click(screen.getByRole("button", { name: "Post tender" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/reached today's limit/);
  });
});
