import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import enAU from "@/messages/en-AU/auth.json";
import godNoticeEnAU from "@/messages/en-AU/godNotice.json";
import { RegisterForm } from "./register-form";

// `registerAction` is a `"use server"` export backed by `next/headers` and
// `server-only` — real in production, but not importable under vitest's
// plain Node environment (no RSC bundler condition). Mocked the same way
// `me-autoplay-section.test.tsx` mocks `me-actions.ts`; this file only
// tests the form's own rendering, never a real submission.
vi.mock("./auth-actions", () => ({ registerAction: vi.fn() }));

function renderForm(props: Partial<React.ComponentProps<typeof RegisterForm>> = {}) {
  return render(
    <NextIntlClientProvider locale="en-AU" messages={{ auth: enAU, godNotice: godNoticeEnAU }}>
      <RegisterForm returnTo={null} defaultRegion="AU" defaultLocale="en-AU" {...props} />
    </NextIntlClientProvider>,
  );
}

/** `years` ago, minus a day, so "today" never lands exactly on the boundary this year. */
function isoDateYearsAgo(years: number): string {
  const now = new Date();
  const d = new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() - 1),
  );
  return d.toISOString().slice(0, 10);
}

describe("RegisterForm — the neutral age gate (6.2.a, 12.4.d/#5)", () => {
  it("shows no computed age and no extra field, no matter what date of birth is typed", () => {
    renderForm();
    const dob = screen.getByLabelText("Date of birth");

    fireEvent.change(dob, { target: { value: isoDateYearsAgo(15) } });
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    fireEvent.change(dob, { target: { value: isoDateYearsAgo(10) } });
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.change(dob, { target: { value: isoDateYearsAgo(30) } });
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Create account" })).toBeEnabled();
  });

  it("the submit button is never disabled by anything typed client-side", () => {
    renderForm();
    fireEvent.change(screen.getByLabelText("Date of birth"), {
      target: { value: isoDateYearsAgo(10) },
    });
    expect(screen.getByRole("button", { name: "Create account" })).toBeEnabled();
  });

  it("below_minimum_age: a final refusal screen with no form at all — the date of birth cannot be edited and resubmitted", () => {
    renderForm({ errorCode: "below_minimum_age" });

    expect(screen.getByText("You need to be 18 or over to join YourTal.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Date of birth")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start over" })).toBeInTheDocument();
  });

  it("an unrelated errorCode renders that code's plain-language message and leaves the form open", () => {
    renderForm({ errorCode: "email_already_registered" });
    expect(screen.getByText("An account with this email already exists.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
  });

  it("an unrecognised errorCode falls back to the generic message", () => {
    renderForm({ errorCode: "some_future_code" });
    expect(
      screen.getByText("Something wasn't quite right. Check your details and try again."),
    ).toBeInTheDocument();
  });
});

describe("RegisterForm: the GOD Group Privacy Notice (god/TASKS.md 9.1.b)", () => {
  it("asks for the tick, unticked and required, with the notice linked", () => {
    renderForm();
    const tick = screen.getByRole("checkbox");
    expect(tick).not.toBeChecked();
    expect(tick).toBeRequired();
    expect(tick).toHaveAttribute("name", "acceptGodNotice");
    expect(tick.closest("label")).toHaveTextContent(
      "I have read and accept the GOD Group Privacy Notice. I understand that my activity in YourTal, SnapApps and Free Tax Returns is combined into one profile, and that businesses receive reports about groups of people, never about me.",
    );
    expect(screen.getByRole("link", { name: "GOD Group Privacy Notice" })).toHaveAttribute(
      "href",
      "https://god.gaiada.com/privacy-notice/",
    );
  });
});
