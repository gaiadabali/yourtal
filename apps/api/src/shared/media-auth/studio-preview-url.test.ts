import { describe, expect, it } from "vitest";
import { verifyHlsUri } from "./hls-token";
import { signStudioPreview, withSignedPreview } from "./studio-preview-url";

const SECRET = "test-only-preview-secret-0123456789abcdef";
const ASSET = "4f1c2a8e-3b7d-4c55-9a10-6d2e8f9b0c11";

describe("signStudioPreview (docs/16 AA7)", () => {
  it("signs an hls/ image so hls-auth accepts it for an hour", () => {
    const now = 1_800_000_000;
    const url = signStudioPreview(
      SECRET,
      `http://127.0.0.1:26900/yourtal-media/hls/${ASSET}/image.webp`,
      ASSET,
      now,
    );
    expect(url).not.toBeNull();
    expect(url?.endsWith(`/${ASSET}/${ASSET}/image.webp`)).toBe(true);
    expect(verifyHlsUri(SECRET, url ?? "", now)).toBe("ok");
    expect(verifyHlsUri(SECRET, url ?? "", now + 2 * 60 * 60)).toBe("expired");
  });

  it("leaves legacy, null and unsigned-config values alone", () => {
    const legacy = "https://yourtal.example/media/posters/x.display.webp";
    expect(signStudioPreview(SECRET, legacy, ASSET)).toBe(legacy);
    expect(signStudioPreview(SECRET, null, ASSET)).toBeNull();
    const stored = `http://h/yourtal-media/hls/${ASSET}/audio.m4a`;
    expect(signStudioPreview(undefined, stored, ASSET)).toBe(stored);
  });

  it("maps a response object and keeps items without mediaUrl as they are", () => {
    const item = { id: ASSET, mediaUrl: `http://h/yourtal-media/hls/${ASSET}/audio.m4a` };
    expect(withSignedPreview(SECRET, item, ASSET).mediaUrl?.startsWith("/media/hls/")).toBe(true);
    const bare: { id: string; mediaUrl?: string | null } = { id: ASSET };
    expect(withSignedPreview(SECRET, bare, ASSET)).toBe(bare);
  });
});
