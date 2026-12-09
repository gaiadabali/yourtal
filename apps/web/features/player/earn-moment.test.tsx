import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { EarnMoment, NotEarningMoment } from "./earn-moment";

describe("the not-earning moment and the identity check (5.9.f)", () => {
  it("does not ask a verified person on a disposable address to verify their email", () => {
    render(
      <NotEarningMoment
        reason="identity_check_required"
        identityCheck={["use_permanent_email"]}
        locale="en-AU"
      />,
    );
    expect(
      screen.getByText("This email address can't be used to earn points."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Send me the verification email" }),
    ).not.toBeInTheDocument();
  });

  it("asks to verify when that is what is missing, or when the server did not say", () => {
    const { unmount } = render(
      <NotEarningMoment
        reason="identity_check_required"
        identityCheck={["verify_email"]}
        locale="en-AU"
      />,
    );
    expect(
      screen.getByRole("button", { name: "Send me the verification email" }),
    ).toBeInTheDocument();
    unmount();
    render(<NotEarningMoment reason="identity_check_required" locale="en-AU" />);
    expect(
      screen.getByRole("button", { name: "Send me the verification email" }),
    ).toBeInTheDocument();
  });
});

describe("the earn moment with cash", () => {
  it("leads with the cash in AUD $ and keeps the points chip after it", () => {
    render(
      <EarnMoment
        points={120}
        unlockAt={null}
        locale="en-AU"
        cash={{ amountMinor: 500, currency: "AUD" }}
      />,
    );
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("AUD $5.00 earned");
    const text = status.textContent ?? "";
    expect(text.indexOf("AUD $5.00")).toBeLessThan(text.indexOf("120"));
  });

  it("names rupiah for an Indonesian viewer", () => {
    render(
      <EarnMoment
        points={120}
        unlockAt={null}
        locale="id-ID"
        cash={{ amountMinor: 25000, currency: "IDR" }}
      />,
    );
    expect(screen.getByRole("status").textContent).toMatch(/Rp\s?25\.000 didapat/);
  });

  it("shows only the points when the campaign paid no cash", () => {
    render(<EarnMoment points={120} unlockAt={null} locale="en-AU" />);
    expect(screen.getByRole("status").textContent).not.toMatch(/A\$|earned/);
  });

  it("marks the cash with the Demo badge, and shows none without cash", () => {
    const { unmount } = render(
      <EarnMoment
        points={120}
        unlockAt={null}
        locale="en-AU"
        cash={{ amountMinor: 500, currency: "AUD" }}
      />,
    );
    expect(screen.getByText("Demo")).toBeInTheDocument();
    unmount();
    render(<EarnMoment points={120} unlockAt={null} locale="en-AU" />);
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
  });
});
