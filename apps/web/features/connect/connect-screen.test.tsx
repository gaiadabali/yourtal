import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { InteractionDetails } from "@yourtal/contracts/oidc/interaction";
import enAU from "@/messages/en-AU/connect.json";
import idID from "@/messages/id-ID/connect.json";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

type Answer = Promise<unknown>;
const consentContinueAction = vi.fn<(uid: string) => Answer>();
const oneTapContinueAction = vi.fn<(uid: string) => Answer>();
const sendContinueAction = vi.fn<(uid: string) => Answer>();
const cancelAction = vi.fn<(uid: string) => Answer>();
const switchAccountAction = vi.fn<() => Answer>();
const resendVerificationAction = vi.fn<() => Answer>();
vi.mock("./connect-actions", () => ({
  consentContinueAction: (uid: string): Answer => consentContinueAction(uid),
  oneTapContinueAction: (uid: string): Answer => oneTapContinueAction(uid),
  sendContinueAction: (uid: string): Answer => sendContinueAction(uid),
  cancelAction: (uid: string): Answer => cancelAction(uid),
  switchAccountAction: (): Answer => switchAccountAction(),
  resendVerificationAction: (): Answer => resendVerificationAction(),
}));

const navigateTo = vi.fn<(url: string) => void>();
const reloadHere = vi.fn<() => void>();
vi.mock("./connect-navigate", () => ({
  navigateTo: (url: string): void => navigateTo(url),
  reloadHere: (): void => reloadHere(),
}));

const { details } = await import("./connect-fixtures");
const { ConnectScreen } = await import("./connect-screen");
const { ConnectEndedView, ConnectReloadView, ConnectUnavailableView } =
  await import("./connect-notice-views");

function renderScreen(value: InteractionDetails, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={{ connect: locale === "en-AU" ? enAU : idID }}
    >
      <ConnectScreen details={value} />
    </NextIntlClientProvider>,
  );
}

function renderEn(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en-AU" messages={{ connect: enAU }}>
      {node}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe("login and create", () => {
  it("login leads with Sign in and links to /login and /register with the way back", () => {
    renderScreen(details({ screen: "login", account: null, sharing: null }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Sign in to continue to SnapApps" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("SnapApps uses your YourTal account to sign you in."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login?returnTo=%2Fconnect%2Fuid_123-abc&app=snapapp",
    );
    expect(screen.getByText(/New to YourTal\?/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create an account" })).toHaveAttribute(
      "href",
      "/register?returnTo=%2Fconnect%2Fuid_123-abc&app=snapapp",
    );
    // GOD apps (2026-12-08): the app's logo beside YourTal's, from the client registry's brand.
    expect(screen.getByRole("img", { name: "SnapApps and YourTal" })).toBeInTheDocument();
  });

  it("shows the neutral GOD mark for a client the web does not know", () => {
    renderScreen(
      details({
        screen: "login",
        account: null,
        sharing: null,
        client: { ...details().client, name: "New app", brand: "someday" },
      }),
    );
    const logos = screen.getByRole("img", { name: "New app and YourTal" });
    expect(logos).toHaveAttribute("data-app-brand", "god");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login?returnTo=%2Fconnect%2Fuid_123-abc&app=god",
    );
  });

  it("create leads with Create an account", () => {
    renderScreen(details({ screen: "create", account: null, sharing: null }));
    expect(screen.getByRole("link", { name: "Create an account" })).toHaveAttribute(
      "href",
      "/register?returnTo=%2Fconnect%2Fuid_123-abc&app=snapapp",
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login?returnTo=%2Fconnect%2Fuid_123-abc&app=snapapp",
    );
  });
});

describe("verify_email", () => {
  const verify = details({ screen: "verify_email", sharing: null });

  it("says where the link went, and reloads the details once it is confirmed", async () => {
    renderScreen(verify);
    expect(screen.getByRole("heading", { level: 1, name: "Check your email" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "We sent a link to ana@example.com. Open it to confirm it's yours, then you'll go on to SnapApps.",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I've confirmed my email" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("resends and confirms it; a throttled resend says to wait", async () => {
    resendVerificationAction.mockResolvedValueOnce({ kind: "sent" });
    renderScreen(verify);
    fireEvent.click(screen.getByRole("button", { name: "Send the link again" }));
    expect(
      await screen.findByText("We've sent a new link to ana@example.com."),
    ).toBeInTheDocument();

    resendVerificationAction.mockResolvedValueOnce({ kind: "throttled" });
    fireEvent.click(screen.getByRole("button", { name: "Send the link again" }));
    expect(
      await screen.findByText("You asked a moment ago. Wait a few minutes, then try again."),
    ).toBeInTheDocument();
  });
});

describe("consent", () => {
  it("shows what an adult in Australia shares, and what is never shared", () => {
    renderScreen(details());
    expect(
      screen.getByRole("heading", { level: 1, name: "Continue to SnapApps as Ana" }),
    ).toBeInTheDocument();
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(screen.getByText("Not you?")).toBeInTheDocument();
    expect(screen.getByText("SnapApps will get:")).toBeInTheDocument();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual([
      "your name and email address",
      "that you're 18 or over",
      "that your YourTal account is for Australia",
    ]);
    expect(
      screen.getByText("It won't get your date of birth, your password or your points."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute(
      "href",
      "https://snapapps.gaiada.com/privacy",
    );
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute(
      "href",
      "https://snapapps.gaiada.com/terms",
    );
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(
      screen.getByText("You can remove SnapApps at any time in YourTal, under Me → Linked apps."),
    ).toBeInTheDocument();
    expect(screen.getByText("You'll go back to snapapps.gaiada.com.")).toBeInTheDocument();
  });

  it("shows the teen line and the Indonesia line from sharing", () => {
    renderScreen(
      details({
        sharing: { claims: ["name", "email", "age_band", "region"], ageBand: "teen", region: "ID" },
      }),
    );
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toContain("that you're under 18");
    expect(items).toContain("that your YourTal account is for Indonesia");
    expect(items).not.toContain("that you're 18 or over");
  });

  it("lists only the claims the app is given", () => {
    renderScreen(details({ sharing: { claims: ["email"], ageBand: "adult", region: "AU" } }));
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "your email address",
    ]);
  });

  it("names the operator when it differs from the app's name", () => {
    renderScreen(details());
    expect(
      screen.getByText(
        "SnapApps is run by Gaiada Pty Ltd. Its privacy policy explains how it uses your details.",
      ),
    ).toBeInTheDocument();
  });

  it("drops the operator clause when the operator is the brand name", () => {
    renderScreen(details({ client: { ...details().client, operator: "SnapApps" } }));
    expect(screen.queryByText(/is run by/)).not.toBeInTheDocument();
    expect(
      screen.getByText("Its privacy policy explains how it uses your details."),
    ).toBeInTheDocument();
  });

  it("says an external app is not run by YourTal, with or without a legal name", () => {
    const base = details().client;
    const { unmount } = renderScreen(
      details({
        client: {
          ...base,
          name: "Free Tax Returns",
          operator: "Free Tax Returns",
          externalOperator: true,
        },
      }),
    );
    expect(screen.getByText(/^Free Tax Returns isn't run by YourTal\./)).toBeInTheDocument();
    expect(screen.queryByText(/is run by/)).not.toBeInTheDocument();
    unmount();

    renderScreen(
      details({
        client: {
          ...base,
          name: "Free Tax Returns",
          operator: "GOD (Global Omni Data)",
          externalOperator: true,
        },
      }),
    );
    expect(
      screen.getByText(/^Free Tax Returns is run by GOD \(Global Omni Data\), not by YourTal\./),
    ).toBeInTheDocument();
  });

  it("Continue posts the screen it was tapped on, then navigates the browser to redirectTo", async () => {
    consentContinueAction.mockResolvedValueOnce({
      kind: "redirect",
      redirectTo: "https://y.test/oidc/auth/x",
    });
    renderScreen(details());
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("https://y.test/oidc/auth/x"));
    expect(consentContinueAction).toHaveBeenCalledWith("uid_123-abc");
    expect(oneTapContinueAction).not.toHaveBeenCalled();
    // The buttons stay off while the browser leaves.
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });

  it("Cancel navigates to what cancel answers", async () => {
    cancelAction.mockResolvedValueOnce({
      kind: "redirect",
      redirectTo: "https://y.test/oidc/auth/c",
    });
    renderScreen(details());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("https://y.test/oidc/auth/c"));
    expect(cancelAction).toHaveBeenCalledWith("uid_123-abc");
  });

  it("reloads the details when the sign-in changed under the person", async () => {
    consentContinueAction.mockResolvedValueOnce({ kind: "reload" });
    renderScreen(details());
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(navigateTo).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
  });

  it("says so when it fails, and lets the person try again", async () => {
    consentContinueAction.mockResolvedValueOnce({ kind: "error" });
    renderScreen(details());
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("Use another account signs out and reloads", async () => {
    switchAccountAction.mockResolvedValueOnce({ kind: "reload" });
    renderScreen(details());
    fireEvent.click(screen.getByRole("button", { name: "Use another account" }));
    await waitFor(() => expect(switchAccountAction).toHaveBeenCalled());
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});

describe("continue", () => {
  const oneTap = details({
    screen: "continue",
    sharing: { claims: ["name"], ageBand: "adult", region: "AU" },
  });

  it("is the one-tap screen: who, which app, Continue and Cancel, nothing else", () => {
    renderScreen(oneTap);
    expect(
      screen.getByRole("heading", { level: 1, name: "Continue to SnapApps as Ana" }),
    ).toBeInTheDocument();
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use another account" })).toBeInTheDocument();
    expect(screen.queryByText("SnapApps will get:")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Privacy policy" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("calls the one-tap action, never the consent one", async () => {
    oneTapContinueAction.mockResolvedValueOnce({ kind: "reload" });
    renderScreen(oneTap);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(oneTapContinueAction).toHaveBeenCalledWith("uid_123-abc"));
    expect(consentContinueAction).not.toHaveBeenCalled();
  });
});

describe("sign_in_again", () => {
  const again = details({ screen: "sign_in_again", sharing: null });

  it("asks for a new sign-in: Sign in again signs out and reloads to the sign-in screen", async () => {
    switchAccountAction.mockResolvedValueOnce({ kind: "reload" });
    renderScreen(again);
    expect(
      screen.getByRole("heading", { level: 1, name: "Sign in again to continue to SnapApps" }),
    ).toBeInTheDocument();
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
    await waitFor(() => expect(switchAccountAction).toHaveBeenCalled());
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("Cancel goes back to the app", async () => {
    cancelAction.mockResolvedValueOnce({
      kind: "redirect",
      redirectTo: "https://y.test/oidc/auth/d",
    });
    renderScreen(again);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("https://y.test/oidc/auth/d"));
  });

  it("renders from the id-ID catalogue", () => {
    renderScreen(again, "id-ID");
    expect(screen.getByRole("button", { name: "Masuk lagi" })).toBeInTheDocument();
  });
});

describe("refused", () => {
  const cases = [
    ["account_on_hold", "Your YourTal account is on hold", /Contact YourTal support/],
    ["region_not_supported", "SnapApps isn't available for your account", /doesn't support/],
    ["teen_not_allowed", "SnapApps is for people 18 and over", /teen account/],
    ["teen_invite_required", "You need an invite from your parent", /parent or guardian/],
  ] as const;

  it.each(cases)("%s", async (refusal, title, body) => {
    cancelAction.mockResolvedValueOnce({
      kind: "redirect",
      redirectTo: "https://y.test/oidc/auth/b",
    });
    renderScreen(details({ screen: "refused", sharing: null, refusal }));
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText(body)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to SnapApps" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("https://y.test/oidc/auth/b"));
    expect(cancelAction).toHaveBeenCalledWith("uid_123-abc");
  });
});

const sendDetails = (overrides: Partial<InteractionDetails> = {}) =>
  details({
    screen: "send",
    sharing: null,
    send: {
      financialYear: "2025-26",
      lineCount: 14,
      to: {
        clientId: "ftr-web",
        name: "Free Tax Returns",
        operator: "GOD (Global Omni Data)",
        externalOperator: true,
        privacyUrl: "https://ftr.test/privacy",
        termsUrl: "https://ftr.test/terms",
        returnHost: "ftr.test",
      },
    },
    ...overrides,
  });

describe("send", () => {
  it("says what is sent and to whom, with the operator and the privacy policy", () => {
    renderScreen(sendDetails());
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Send your 2025-26 deductions to Free Tax Returns?",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Signed in as Ana")).toBeInTheDocument();
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(
      screen.getByText(/SnapApps will send Free Tax Returns 14 deduction lines for 2025-26: /),
    ).toBeInTheDocument();
    expect(screen.getByText(/It arrives as an import for you to check\./)).toBeInTheDocument();
    expect(
      screen.getByText(/Free Tax Returns is run by GOD \(Global Omni Data\), not by YourTal\./),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute(
      "href",
      "https://ftr.test/privacy",
    );
  });

  it("says one deduction line for one", () => {
    const value = sendDetails();
    renderScreen({ ...value, send: { ...value.send!, lineCount: 1 } });
    expect(screen.getByText(/ 1 deduction line for /)).toBeInTheDocument();
  });

  it("says what is sent when there are no deduction lines, only kilometres", () => {
    const value = sendDetails();
    renderScreen({ ...value, send: { ...value.send!, lineCount: 0 } });
    expect(
      screen.getByText(
        /SnapApps will send Free Tax Returns your occupation and work kilometres for 2025-26\. Not the receipts/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/0 deduction/)).not.toBeInTheDocument();
  });

  it("says the same in Indonesian for kilometres only and for lines", () => {
    const value = sendDetails();
    renderScreen({ ...value, send: { ...value.send!, lineCount: 0 } }, "id-ID");
    expect(
      screen.getByText(
        /SnapApps akan mengirim pekerjaan dan kilometer kerjamu untuk 2025-26 ke Free Tax Returns\. Bukan/,
      ),
    ).toBeInTheDocument();
  });

  it("says many deduction lines for many", () => {
    const value = sendDetails();
    renderScreen({ ...value, send: { ...value.send!, lineCount: 120 } });
    expect(screen.getByText(/ 120 deduction lines for 2025-26: /)).toBeInTheDocument();
  });

  it("Send approves, then goes where the API says", async () => {
    sendContinueAction.mockResolvedValueOnce({
      kind: "redirect",
      redirectTo: "https://y.test/oidc/auth/b",
    });
    renderScreen(sendDetails());
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("https://y.test/oidc/auth/b"));
    expect(sendContinueAction).toHaveBeenCalledWith("uid_123-abc");
    expect(cancelAction).not.toHaveBeenCalled();
  });

  it("Cancel sends nothing", async () => {
    cancelAction.mockResolvedValueOnce({ kind: "redirect", redirectTo: "https://y.test/c" });
    renderScreen(sendDetails());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("https://y.test/c"));
    expect(sendContinueAction).not.toHaveBeenCalled();
  });

  it("a failed Send says so and stays", async () => {
    sendContinueAction.mockResolvedValueOnce({ kind: "error" });
    renderScreen(sendDetails());
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it("renders from the id-ID catalogue", () => {
    renderScreen(sendDetails(), "id-ID");
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Kirim pengurang pajak 2025-26 kamu ke Free Tax Returns?",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Kirim" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Batal" })).toBeInTheDocument();
  });

  it.each([
    [
      "not_connected",
      "Sign in to Free Tax Returns with YourTal once, then send again from SnapApps.",
    ],
    [
      "wrong_account",
      "This was started from another YourTal account. Switch back to the one you use in SnapApps.",
    ],
    ["expired", "This has expired. Start again from SnapApps."],
    ["not_allowed", "Free Tax Returns is for adults in Australia."],
  ] as const)("refused for %s ends with Nothing was sent", async (sendProblem, text) => {
    cancelAction.mockResolvedValueOnce({ kind: "redirect", redirectTo: "https://y.test/c" });
    renderScreen(
      details({ screen: "refused", sharing: null, refusal: "send_refused", sendProblem }),
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "We couldn't send your deductions" }),
    ).toBeInTheDocument();
    expect(screen.getByText(`${text} Nothing was sent.`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to SnapApps" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("https://y.test/c"));
  });

  it("every send refusal has an id-ID message ending Tidak ada yang terkirim", () => {
    for (const sendProblem of [
      "not_connected",
      "wrong_account",
      "expired",
      "not_allowed",
    ] as const) {
      const { unmount } = renderScreen(
        details({ screen: "refused", sharing: null, refusal: "send_refused", sendProblem }),
        "id-ID",
      );
      expect(screen.getByText(/Tidak ada yang terkirim\.$/)).toBeInTheDocument();
      unmount();
    }
  });
});

describe("a teen at SnapApps", () => {
  const teen: InteractionDetails["sharing"] = {
    claims: ["name", "email", "age_band", "region"],
    ageBand: "teen",
    region: "AU",
  };

  it("with the guardian's invite: who can see what, and Continue records consent", async () => {
    consentContinueAction.mockResolvedValueOnce({
      kind: "redirect",
      redirectTo: "https://y.test/oidc/auth/t",
    });
    renderScreen(details({ sharing: teen, teenInvite: { parentName: "Pat" } }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Join SnapApps with Pat's invite" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Pat can see everything you add to SnapApps/)).toBeInTheDocument();
    expect(
      screen.getByText(/that you're under 18, and that your YourTal account is for Australia/),
    ).toBeInTheDocument();
    expect(screen.getByText("You won't earn YourTal points for receipts.")).toBeInTheDocument();
    // The same disclosures as an adult gets.
    expect(
      screen.getByText(/SnapApps is run by Gaiada Pty Ltd\. Its privacy policy/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute(
      "href",
      "https://snapapps.gaiada.com/privacy",
    );
    expect(screen.getByRole("link", { name: "Terms" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("https://y.test/oidc/auth/t"));
    expect(consentContinueAction).toHaveBeenCalledWith("uid_123-abc");
    expect(screen.getByRole("button", { name: "Not now" })).toBeInTheDocument();
  });

  it("renders from the id-ID catalogue", () => {
    renderScreen(details({ sharing: teen, teenInvite: { parentName: "Pat" } }), "id-ID");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Bergabung dengan SnapApps lewat undangan Pat",
    );
  });

  it.each([
    ["not_approved", /hasn't approved your YourTal account yet/],
    ["wrong_inviter", /wasn't made by the parent or guardian/],
    ["invite_expired", /expired or has already been used/],
  ] as const)("refused for %s says why", (inviteProblem, body) => {
    renderScreen(
      details({ screen: "refused", sharing: null, refusal: "teen_invite_required", inviteProblem }),
    );
    expect(screen.getByText(body)).toBeInTheDocument();
  });
});

describe("ended and unavailable", () => {
  it("a gone or foreign sign-in is a plain page with no way to continue", () => {
    renderEn(<ConnectEndedView />);
    expect(
      screen.getByRole("heading", { level: 1, name: "This sign-in has ended" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Go back to the app and try again.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("an unreachable API offers a retry, which reloads", async () => {
    renderEn(<ConnectUnavailableView />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});

describe("Indonesian", () => {
  it("renders the consent screen from the id-ID catalogue", () => {
    renderScreen(details(), "id-ID");
    expect(
      screen.getByRole("heading", { level: 1, name: "Lanjutkan ke SnapApps sebagai Ana" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lanjutkan" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Batal" })).toBeInTheDocument();
    expect(screen.getByText("Kamu akan kembali ke snapapps.gaiada.com.")).toBeInTheDocument();
  });
});

describe("no interaction cookie: one reload, then ended", () => {
  it("reloads the same address once and says so in the meantime", () => {
    renderEn(<ConnectReloadView uid="uid_1" />);
    expect(reloadHere).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { level: 1, name: "Continuing…" })).toBeInTheDocument();
    expect(window.sessionStorage.getItem("connect-reload:uid_1")).toBe("1");
  });

  it("shows ended, and does not reload again, on the visit after the reload", () => {
    window.sessionStorage.setItem("connect-reload:uid_1", "1");
    renderEn(<ConnectReloadView uid="uid_1" />);
    expect(reloadHere).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "This sign-in has ended" })).toBeInTheDocument();
  });

  it("guards each sign-in on its own", () => {
    window.sessionStorage.setItem("connect-reload:uid_1", "1");
    renderEn(<ConnectReloadView uid="uid_2" />);
    expect(reloadHere).toHaveBeenCalledTimes(1);
  });

  it("is Indonesian in id-ID", () => {
    render(
      <NextIntlClientProvider locale="id-ID" messages={{ connect: idID }}>
        <ConnectReloadView uid="uid_1" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "Melanjutkan…" })).toBeInTheDocument();
  });
});
