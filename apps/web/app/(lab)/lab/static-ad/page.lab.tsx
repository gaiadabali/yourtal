import { campaignSchema } from "@yourtal/contracts/campaign";
import { campaignTermsSchema } from "@yourtal/contracts/campaign/terms";
import { publicLocaleConfig } from "@/features/public/public-locale";
import { computeOpenViewCopy } from "@/features/open-view/open-view-copy";
import { OpenViewStaticPlayer } from "@/features/open-view/open-view-static-player";
import { StaticAdPlayer } from "@/features/player/static-ad-player";

/**
 * `/lab/static-ad`: the image and the audio player at their start screen (the watch page) and
 * playing without an account (Open Viewing). No session is started: the rendered gate lays out
 * what is on screen before any media loads.
 */
const POSTER =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' width='1200' height='800'><rect width='100%' height='100%' fill='#cbd5e1'/></svg>",
  );

/** One second of silence, so the audio element has a file that loads without a network. */
const SILENCE = (() => {
  const samples = 8_000;
  const wav = Buffer.alloc(44 + samples);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8_000, 24);
  wav.writeUInt32LE(8_000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples, 40);
  wav.fill(128, 44);
  return `data:audio/wav;base64,${wav.toString("base64")}`;
})();

const BASE = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "long_form",
  title: "Behind the roast",
  merchantId: "22222222-2222-4222-8222-222222222222",
  merchantName: "Bean Co",
  synopsis: "How the beans are sourced and roasted.",
  chapters: [{ title: "Full", startSeconds: 0, rewardWeight: 1 }],
  estimatedDataMb: 1,
  rewardPoints: 100,
  questionCount: 1,
  scoringRule: "base_plus_accuracy_bonus",
  status: "active",
  publishedAt: "2026-09-19T09:00:00.000Z",
  businessId: "22222222-2222-4222-8222-222222222222",
  region: "AU",
  audience: "all_ages",
  contentCategory: "food-and-drink",
  posterUrl: POSTER,
  teaserUrl: POSTER,
  captionsUrl: null,
  aspect: "16:9",
  estimatedBytes: 100_000,
  startsAt: "2026-09-19T09:00:00.000Z",
  endsAt: "2027-12-19T09:00:00.000Z",
  openViewing: true,
};

const IMAGE = campaignSchema.parse({
  ...BASE,
  format: "image",
  durationSeconds: 6,
  mediaUrl: POSTER,
  hlsUrl: POSTER,
  videoSource: { kind: "hls", manifestUrl: POSTER },
  altText: "A barista pouring a latte onto a wooden counter",
  imageWidth: 1200,
  imageHeight: 800,
});

const AUDIO = campaignSchema.parse({
  ...BASE,
  format: "audio",
  durationSeconds: 30,
  mediaUrl: SILENCE,
  hlsUrl: SILENCE,
  videoSource: { kind: "hls", manifestUrl: SILENCE },
  transcript: "Welcome to Bean Co, where the coffee is fresh and the welcome is warm.",
});

function termsFor(campaign: { id: string; durationSeconds: number }) {
  return campaignTermsSchema.parse({
    campaignId: campaign.id,
    version: 1,
    rewardPoints: 75,
    questionCount: 1,
    scoringRule: "base_plus_accuracy_bonus",
    durationSeconds: campaign.durationSeconds,
    accuracyBonusPoints: 25,
    effectiveFrom: "2026-09-19T09:00:00.000Z",
  });
}

export default function LabStaticAdPage() {
  const config = publicLocaleConfig("au");
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-6">
      <h1 className="font-display text-headline text-fg">Image and audio</h1>
      <section data-testid="image-player" className="flex flex-col gap-3">
        <h2 className="text-title font-sans font-semibold text-fg">Image</h2>
        <StaticAdPlayer campaign={IMAGE} terms={termsFor(IMAGE)} locale="en-AU" />
      </section>
      <section data-testid="audio-player" className="flex flex-col gap-3">
        <h2 className="text-title font-sans font-semibold text-fg">Audio</h2>
        <StaticAdPlayer campaign={AUDIO} terms={termsFor(AUDIO)} locale="en-AU" />
      </section>
      <section data-testid="image-open-view" className="flex flex-col gap-3">
        <h2 className="text-title font-sans font-semibold text-fg">Image, open viewing</h2>
        <OpenViewStaticPlayer
          format="image"
          campaignId={IMAGE.id}
          title={IMAGE.title}
          posterUrl={POSTER}
          src={POSTER}
          altText={IMAGE.altText ?? null}
          transcript={null}
          durationSeconds={6}
          imageWidth={1200}
          imageHeight={800}
          sessionId="lab"
          copy={computeOpenViewCopy(IMAGE, 25, config)}
          locale="en-AU"
        />
      </section>
      <section data-testid="audio-open-view" className="flex flex-col gap-3">
        <h2 className="text-title font-sans font-semibold text-fg">Audio, open viewing</h2>
        <OpenViewStaticPlayer
          format="audio"
          campaignId={AUDIO.id}
          title={AUDIO.title}
          posterUrl={POSTER}
          src={SILENCE}
          altText={null}
          transcript={AUDIO.transcript ?? null}
          durationSeconds={30}
          sessionId="lab"
          copy={computeOpenViewCopy(AUDIO, 25, config)}
          locale="en-AU"
        />
      </section>
    </main>
  );
}
