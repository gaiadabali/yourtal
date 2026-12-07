import { adFormatOf } from "@yourtal/contracts/campaign/ad-format";
import { StaticAdPlayer } from "./static-ad-player-lazy";
import { VideoPlayer, type VideoPlayerProps } from "./video-player";

export type WatchPlayerProps = VideoPlayerProps;

/**
 * The watch page's one player: a video plays in the video player, an image or an audio clip in
 * the static-ad player. No "use client": the format is chosen on the server, so the format
 * contract never ships to the browser.
 */
export function WatchPlayer(props: WatchPlayerProps) {
  return adFormatOf(props.campaign) === "video" ? (
    <VideoPlayer {...props} />
  ) : (
    <StaticAdPlayer {...props} />
  );
}
