import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { LIBRARY_RESULT } from "@/features/offers/offers-fixtures";
import { renderOffers } from "@/features/offers/offers-test-i18n";
import { LibraryResults } from "./library-results";
import { LibrarySearchForm } from "./library-search-form";

describe("LibraryResults", () => {
  it("shows the worth first, then the points price, and links to the coupon", () => {
    renderOffers(<LibraryResults result={LIBRARY_RESULT} query="running shoes" />);
    expect(
      screen.getByRole("heading", { name: "2 coupons for “running shoes”" }),
    ).toBeInTheDocument();
    const [first] = screen.getAllByTestId("library-card");
    const text = first!.textContent ?? "";
    expect(text.indexOf("Worth AUD $50.00")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("Worth AUD $50.00")).toBeLessThan(text.indexOf("2,500"));
    expect(within(first!).getByTestId("library-points")).toHaveTextContent(/2,500/);
    expect(
      within(first!).getByRole("link", { name: "View coupon: $50 off running shoes" }),
    ).toHaveAttribute("href", "/store/6f1a0000-0000-4000-8000-000000000001");
  });

  it("flags only the coupons in the member's area", () => {
    renderOffers(<LibraryResults result={LIBRARY_RESULT} query="running shoes" />);
    const cards = screen.getAllByTestId("library-card");
    expect(within(cards[0]!).getByText("In your area")).toBeInTheDocument();
    expect(within(cards[1]!).queryByText("In your area")).not.toBeInTheDocument();
  });

  it("keeps the ranking the API sent", () => {
    renderOffers(<LibraryResults result={LIBRARY_RESULT} query="running shoes" />);
    const worth = screen.getAllByTestId("library-worth").map((el) => el.textContent);
    expect(worth).toEqual(["Worth AUD $50.00", "Worth AUD $100.00"]);
  });

  it("has an empty state for no query", () => {
    renderOffers(<LibraryResults result={null} query="" />);
    expect(screen.getByRole("heading", { name: "What are you about to buy?" })).toBeInTheDocument();
  });

  it("has an empty state for no matches that names the query", () => {
    renderOffers(<LibraryResults result={{ ...LIBRARY_RESULT, matches: [] }} query="zzzz" />);
    expect(screen.getByRole("heading", { name: "No coupons match “zzzz”" })).toBeInTheDocument();
  });

  it("reads in Bahasa Indonesia", () => {
    renderOffers(<LibraryResults result={LIBRARY_RESULT} query="sepatu lari" />, "id-ID");
    expect(screen.getAllByText(/^Senilai /)).toHaveLength(2);
    expect(screen.getByText("Di areamu")).toBeInTheDocument();
  });
});

describe("LibrarySearchForm", () => {
  it("is a plain GET form with a labelled search box", () => {
    renderOffers(<LibrarySearchForm query="shoes" />);
    const box = screen.getByRole("searchbox", { name: "What are you about to buy?" });
    expect(box).toHaveValue("shoes");
    expect(box).toHaveAttribute("name", "q");
    const form = screen.getByRole("search");
    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveAttribute("action", "/store/library");
  });

  it("asks for at least two letters when the query is too short", () => {
    renderOffers(<LibrarySearchForm query="a" tooShort />);
    expect(screen.getByText("Type at least 2 letters.")).toBeInTheDocument();
  });
});
