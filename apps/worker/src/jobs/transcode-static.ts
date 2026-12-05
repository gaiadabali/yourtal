import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  checkAudioFacts,
  checkImageFacts,
  describeAdFileProblem,
  type AdFileProblem,
} from "@yourtal/contracts/campaign/ad-format";
import type { MediaReadyCallbackRequest } from "@yourtal/contracts/studio/media";
import { renderPosterLadder, type RenderedPoster } from "@yourtal/media/ffmpeg-transcode";
import { publicMediaUrl } from "@yourtal/media/hls-origin";
import {
  judgeAudioProbe,
  judgeImageProbe,
  probeStatic,
  renderAudio,
  renderAudioPoster,
  renderImageDisplay,
  staticOutputPath,
} from "@yourtal/media/static-media";
import {
  adAudioObjectKey,
  adImageObjectKey,
  createMediaClient,
  getRawObject,
  posterObjectKey,
  putMediaOutput,
  putPosterLadder,
} from "@yourtal/media/studio-media";
import { classifyAspect, type VideoAspect } from "@yourtal/media/video-shape";

/** A refusal the author can act on: its text is safe to show (unlike an ffmpeg failure, which carries a command line). */
export class StaticFileRefusal extends Error {
  constructor(readonly problem: AdFileProblem) {
    super(describeAdFileProblem(problem));
  }
}

export interface PreparedStatic {
  readonly format: "image" | "audio";
  readonly mediaPath: string;
  readonly mediaBytes: number;
  readonly posters: RenderedPoster[];
  readonly posterAspect: VideoAspect;
  readonly width?: number;
  readonly height?: number;
  readonly durationSeconds?: number;
}

/**
 * Judges the file by what it really is (never by its declared type), then
 * produces the public copy and the poster sizes. ffmpeg only, no storage, so it
 * is testable on its own.
 */
export async function prepareStatic(
  format: "image" | "audio",
  inputPath: string,
  workDir: string,
): Promise<PreparedStatic> {
  const probe = await probeStatic(inputPath);
  const mediaPath = staticOutputPath(workDir, format);
  if (format === "image") {
    const verdict = judgeImageProbe(probe);
    if (!verdict.ok) throw new StaticFileRefusal(verdict.problem);
    const problem = checkImageFacts(verdict);
    if (problem !== null) throw new StaticFileRefusal(problem);
    await renderImageDisplay(inputPath, mediaPath);
    const posters = await renderPosterLadder(mediaPath, workDir, 0);
    return {
      format,
      mediaPath,
      mediaBytes: statSync(mediaPath).size,
      posters,
      // Same buckets as video, so a square image is stored and drawn as 1:1.
      posterAspect: classifyAspect(verdict.width, verdict.height),
      width: verdict.width,
      height: verdict.height,
    };
  }
  const facts = judgeAudioProbe(probe);
  const problem = checkAudioFacts(facts);
  if (problem !== null) throw new StaticFileRefusal(problem);
  await renderAudio(inputPath, mediaPath);
  const posterSource = path.join(workDir, "audio-poster.png");
  await renderAudioPoster(inputPath, posterSource);
  const posters = await renderPosterLadder(posterSource, workDir, 0);
  return {
    format,
    mediaPath,
    mediaBytes: statSync(mediaPath).size,
    posters,
    posterAspect: "16:9",
    durationSeconds: Math.max(1, facts.durationSeconds),
  };
}

/** The job's image/audio branch: download, judge, render, upload, report what was made. */
export async function transcodeStatic(
  data: { assetId: string; rawObjectKey: string; format: "image" | "audio" },
  workDir: string,
): Promise<MediaReadyCallbackRequest> {
  const extension = data.rawObjectKey.split(".").pop() ?? "bin";
  const inputPath = path.join(workDir, `source.${extension}`);
  const client = createMediaClient();
  try {
    writeFileSync(inputPath, await getRawObject(client, data.rawObjectKey));
    const prepared = await prepareStatic(data.format, inputPath, workDir);
    const mediaKey =
      data.format === "image" ? adImageObjectKey(data.assetId) : adAudioObjectKey(data.assetId);
    await putMediaOutput(client, {
      kind: data.format,
      key: mediaKey,
      body: readFileSync(prepared.mediaPath),
    });
    const posterVariants = await putPosterLadder(
      client,
      data.assetId,
      prepared.posters,
      prepared.posterAspect,
    );
    return {
      status: "ready_static",
      format: data.format,
      mediaUrl: publicMediaUrl(mediaKey),
      bytes: prepared.mediaBytes,
      posterUrl: publicMediaUrl(posterObjectKey(data.assetId)),
      posterVariants,
      aspect: prepared.posterAspect,
      ...(prepared.width === undefined ? {} : { width: prepared.width }),
      ...(prepared.height === undefined ? {} : { height: prepared.height }),
      ...(prepared.durationSeconds === undefined
        ? {}
        : { durationSeconds: prepared.durationSeconds }),
    };
  } finally {
    client.destroy();
  }
}
