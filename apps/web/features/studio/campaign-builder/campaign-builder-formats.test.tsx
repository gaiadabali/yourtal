import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enAreas from "@/messages/en-AU/areas.json";
import enStudio from "@/messages/en-AU/studio.json";
import enTaxonomy from "@/messages/en-AU/taxonomy.json";
import { RegionProvider } from "@/features/region/region-context";
import {
  createCampaignDraftLive,
  submitCampaignDraftLive,
  updateCampaignDraftDetailsLive,
} from "./campaign-builder-actions";
import type { CampaignDraft } from "./campaign-draft";
import { completeQuestionBank } from "./campaign-draft-fixtures";
import { liveAllocation, liveDraft, LIVE_BUSINESS_ID } from "./campaign-draft-live-fixtures";
import { CampaignBuilderScreen } from "./campaign-builder-screen";
import type * as QuestionLiveActions from "../question-bank/question-live-actions";
import { listQuestionsLive } from "../question-bank/question-live-actions";

vi.mock("./campaign-builder-actions", () => ({
  createCampaignDraftLive: vi.fn(),
  updateCampaignDraftDetailsLive: vi.fn(),
  setRewardConfigLive: vi.fn(),
  submitCampaignDraftLive: vi.fn(),
}));
vi.mock("./media-upload-client", () => ({ uploadCampaignVideo: vi.fn() }));
vi.mock("../question-bank/question-live-actions", async (importOriginal) => ({
  ...(await importOriginal<typeof QuestionLiveActions>()),
  listQuestionsLive: vi.fn().mockResolvedValue({ ok: true, value: [] }),
}));
vi.mock("@/features/areas/area-actions", () => ({
  fetchAreaStatesAction: vi
    .fn()
    .mockResolvedValue({ ok: true, data: { region: "AU", states: [] } }),
  fetchAreaPlacesAction: vi.fn(),
  fetchAreaSummariesAction: vi.fn().mockResolvedValue({
    ok: true,
    data: { region: "AU", areas: [] },
  }),
}));

const update = vi.mocked(updateCampaignDraftDetailsLive);
const create = vi.mocked(createCampaignDraftLive);
const submit = vi.mocked(submitCampaignDraftLive);

const TITLE = "Weekend offer";

function renderLive(drafts: CampaignDraft[]) {
  return render(
    <NextIntlClientProvider
      locale="en-AU"
      messages={{ studio: enStudio, areas: enAreas, taxonomy: enTaxonomy }}
    >
      <RegionProvider region="AU">
        <CampaignBuilderScreen
          businessId={LIVE_BUSINESS_ID}
          merchantName="Snap App"
          initialDrafts={drafts}
          canEdit
          isVerified
          isLiveMode
          allocations={[liveAllocation()]}
        />
      </RegionProvider>
    </NextIntlClientProvider>,
  );
}

/** Everything review needs except the format's own text. */
const READY = {
  title: TITLE,
  synopsis: "Two coffees for one, all week.",
  durationSeconds: 20,
  posterUrl: "https://media.test/poster.webp",
  rewardPoints: 2,
  questionCount: 5,
  scoringRule: "per_question",
  rewardConfig: {
    allocationId: "alloc_biz:purchase-1",
    rewardPointsPerCompletion: 2,
    accuracyBonusPoints: 0,
    maxPointsForCampaign: 100,
    dailyCapPoints: null,
  },
} as const;

const imageDraft = (altText: string | null = null) =>
  liveDraft({
    ...READY,
    adFormat: "image",
    mediaUrl: "https://media.test/offer.webp",
    imageWidth: 1600,
    imageHeight: 900,
    altText,
  });

const audioDraft = (transcript: string | null = null) =>
  liveDraft({ ...READY, adFormat: "audio", mediaUrl: "https://media.test/talk.mp3", transcript });

async function openFirstDraft() {
  await userEvent.click(await screen.findByRole("button", { name: new RegExp(TITLE) }));
  return screen.findByRole("textbox", { name: "Campaign title" }, { timeout: 10_000 });
}

function checklist() {
  const list = screen.queryByText("Before you submit, this campaign needs:")?.parentElement;
  return list
    ? within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent)
    : [];
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listQuestionsLive).mockResolvedValue({ ok: true, value: completeQuestionBank(15) });
  update.mockResolvedValue({ ok: true, value: imageDraft() });
});

describe("Choosing a format when a campaign is created (live)", () => {
  it("sends the chosen image format and view time", async () => {
    const user = userEvent.setup();
    create.mockResolvedValue({ ok: true, value: imageDraft() });
    renderLive([]);

    await user.click(screen.getByRole("button", { name: "New campaign" }));
    await user.click(screen.getByRole("radio", { name: "Image" }));
    const viewTime = screen.getByRole("spinbutton", { name: "View time (seconds)" });
    await user.clear(viewTime);
    await user.type(viewTime, "12");
    await user.click(screen.getByRole("button", { name: "Create campaign" }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        LIVE_BUSINESS_ID,
        "Snap App",
        expect.objectContaining({ synopsis: "" }),
        { format: "image", kind: "long_form", durationSeconds: 12 },
      ),
    );
    // The editor opens on the new image campaign, and the format is shown, not editable.
    expect(await screen.findByRole("tab", { name: "Image" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Audio" })).not.toBeInTheDocument();
  });

  it("sends a Short as a video of kind quick", async () => {
    const user = userEvent.setup();
    create.mockResolvedValue({
      ok: true,
      value: liveDraft({ kind: "quick", durationSeconds: 60 }),
    });
    renderLive([]);

    await user.click(screen.getByRole("button", { name: "New campaign" }));
    await user.click(screen.getByRole("radio", { name: "Short" }));
    await user.click(screen.getByRole("button", { name: "Create campaign" }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(LIVE_BUSINESS_ID, "Snap App", expect.anything(), {
        format: "video",
        kind: "quick",
        durationSeconds: 60,
      }),
    );
  });
});

describe("Alt text and transcript (live)", () => {
  it("shows the format in the list and the editor as words", async () => {
    renderLive([imageDraft(), liveDraft({ kind: "quick", title: "Quick one" })]);
    expect(screen.getAllByText("Image").length).toBeGreaterThan(0);
    expect(screen.getByText("Short")).toBeInTheDocument();
    await openFirstDraft();
    expect(screen.getByText("Format:")).toBeInTheDocument();
  });

  it("an image asks for alt text on the Image tab, saves it, and blocks submit until it is long enough", async () => {
    const user = userEvent.setup();
    renderLive([imageDraft()]);
    await openFirstDraft();

    expect(checklist()).toEqual([
      "Alt text of at least 5 characters describing the image (Image tab).",
    ]);
    expect(screen.getByRole("button", { name: "Submit for review" })).toBeDisabled();

    await user.click(screen.getByRole("tab", { name: "Image" }));
    const alt = screen.getByRole("textbox", {
      name: "Describe the image for people who cannot see it",
    });
    expect(alt).toBeRequired();
    // The processed picture is shown with the alt text it will carry.
    expect(screen.getByRole("img", { name: "Your uploaded image" })).toBeInTheDocument();

    await user.type(alt, "Two");
    expect(await screen.findByRole("alert")).toHaveTextContent("Write at least 5 characters.");
    expect(screen.getByRole("button", { name: "Submit for review" })).toBeDisabled();

    await user.type(alt, " coffees on a table");
    expect(screen.getByRole("img", { name: "Two coffees on a table" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit for review" })).toBeEnabled();

    // The text goes through the same autosave as the other details, and only an image sends altText.
    await waitFor(
      () =>
        expect(update).toHaveBeenCalledWith(
          LIVE_BUSINESS_ID,
          expect.any(String),
          "Snap App",
          expect.objectContaining({ altText: "Two coffees on a table" }),
        ),
      { timeout: 4_000 },
    );
    expect(update.mock.calls.at(-1)?.[3]).not.toHaveProperty("transcript");
  });

  it("audio asks for a transcript, saves it, and blocks submit until it is long enough", async () => {
    const user = userEvent.setup();
    update.mockResolvedValue({ ok: true, value: audioDraft() });
    renderLive([audioDraft()]);
    await openFirstDraft();

    expect(checklist()).toEqual(["A transcript of at least 20 characters (Audio tab)."]);
    await user.click(screen.getByRole("tab", { name: "Audio" }));
    const transcript = screen.getByRole("textbox", { name: "Transcript of the audio" });
    expect(transcript).toBeRequired();
    expect(document.querySelector("audio")).toHaveAttribute("src", "https://media.test/talk.mp3");

    await user.type(transcript, "Too short");
    expect(screen.getByRole("button", { name: "Submit for review" })).toBeDisabled();

    await user.type(transcript, " but now it is a proper transcript of the clip");
    expect(screen.getByRole("button", { name: "Submit for review" })).toBeEnabled();
    await waitFor(
      () =>
        expect(update).toHaveBeenCalledWith(
          LIVE_BUSINESS_ID,
          expect.any(String),
          "Snap App",
          expect.objectContaining({
            transcript: "Too short but now it is a proper transcript of the clip",
          }),
        ),
      { timeout: 4_000 },
    );
    expect(update.mock.calls.at(-1)?.[3]).not.toHaveProperty("altText");
  });

  it("words a server refusal for the missing alt text from the author's own catalogue", async () => {
    const user = userEvent.setup();
    submit.mockResolvedValue({
      ok: false,
      message: "campaign not ready",
      code: "campaign_not_ready",
      details: { missing: ["alt_text"], questionsNeeded: 15, questionsHave: 15 },
    });
    renderLive([imageDraft("Two coffees on a table")]);
    await openFirstDraft();

    await user.click(screen.getByRole("button", { name: "Submit for review" }));
    expect(await screen.findByText("Before you submit, this campaign needs:")).toBeInTheDocument();
    expect(checklist()).toEqual([
      "Alt text of at least 5 characters describing the image (Image tab).",
    ]);
  });

  it("a video campaign is unchanged: no alt text, no transcript, chapters still there", async () => {
    const user = userEvent.setup();
    renderLive([liveDraft({ title: TITLE })]);
    await openFirstDraft();
    expect(checklist()).toContain("A video (Video & chapters tab).");
    await user.click(screen.getByRole("tab", { name: "Video & chapters" }));
    expect(
      screen.queryByRole("textbox", { name: "Describe the image for people who cannot see it" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: "Transcript of the audio" }),
    ).not.toBeInTheDocument();
  });

  it("reads 'the creative file' as an image or audio file in the checklist when none is uploaded", async () => {
    renderLive([liveDraft({ ...READY, adFormat: "image" })]);
    await openFirstDraft();
    expect(checklist()).toContain("The image file (Image tab).");
  });
});
