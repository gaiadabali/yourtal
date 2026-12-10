import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import demoEn from "@/messages/en-AU/demo.json";
import demoId from "@/messages/id-ID/demo.json";
import { DemoBadge, DemoBadgeView } from "./demo-badge";
import { getDemoTranslator } from "./demo-i18n";

function mount(ui: React.ReactNode, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={{ demo: locale === "en-AU" ? demoEn : demoId }}
    >
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("DemoBadge", () => {
  it("shows a bare Demo badge", () => {
    mount(<DemoBadge />);
    expect(screen.getByText("Demo")).toBeInTheDocument();
  });

  it("adds the plain line when asked", () => {
    mount(<DemoBadge caption="parcel" />);
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(screen.getByText("Demo parcel. Nothing was posted.")).toBeInTheDocument();
  });

  it("reads in Bahasa Indonesia and keeps the verbatim parts", () => {
    mount(<DemoBadge caption="bankDetails" />, "id-ID");
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(
      screen.getByText("Pakai data rekening demo: BSB 110-000, nomor rekening 000123456."),
    ).toBeInTheDocument();
  });

  it("renders from a plain translator for a screen with no provider", () => {
    render(<DemoBadgeView label={getDemoTranslator("id-ID")("badge")} />);
    expect(screen.getByText("Demo")).toBeInTheDocument();
  });
});
