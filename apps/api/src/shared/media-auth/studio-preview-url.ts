import { signHlsPath } from "./hls-token";

/** How long a Studio preview of an image or audio file stays valid. */
export const STUDIO_PREVIEW_TTL_SECONDS = 60 * 60;

/**
 * docs/16 AA7: an image or audio ad file under the bucket's `hls/` prefix is
 * only served on a signed `/media/hls/...` URL, so Studio's own preview gets
 * one too, keyed on the asset or draft id instead of a watch session. A file
 * stored before the move (a public `posters/` or `teasers/` URL), a video's
 * null, or a missing secret leave the stored value as it is.
 */
export function signStudioPreview(
  secret: string | undefined,
  mediaUrl: string | null,
  ownerId: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): string | null {
  if (mediaUrl === null || secret === undefined || secret === "") return mediaUrl;
  let pathname: string;
  try {
    pathname = new URL(mediaUrl).pathname;
  } catch {
    return mediaUrl;
  }
  const marker = "/hls/";
  const index = pathname.indexOf(marker);
  if (index === -1) return mediaUrl;
  const relative = pathname.slice(index + marker.length).replace(/^\/+/, "");
  return signHlsPath(secret, ownerId, relative, nowSeconds + STUDIO_PREVIEW_TTL_SECONDS);
}

/** The same, over any Studio response object carrying `mediaUrl`. */
export function withSignedPreview<T extends { readonly mediaUrl?: string | null }>(
  secret: string | undefined,
  item: T,
  ownerId: string,
): T {
  if (item.mediaUrl === undefined) return item;
  return { ...item, mediaUrl: signStudioPreview(secret, item.mediaUrl, ownerId) };
}
