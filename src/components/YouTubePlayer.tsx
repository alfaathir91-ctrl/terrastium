import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";

type Props = {
  videoId: string;
  title: string;
  thumbnail: string | null;
  durationSeconds: number;
  channelTitle?: string | null;
  embeddable: boolean;
};

function formatDuration(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * Metadata-only YouTube preview. Renders the poster supplied by the YouTube
 * Data API and, on user action, the official privacy-enhanced embed iframe.
 * This component never downloads, scrapes, extracts or caches video/audio.
 */
export default function YouTubePlayer({
  videoId,
  title,
  thumbnail,
  durationSeconds,
  channelTitle,
  embeddable,
}: Props) {
  const { t } = useLanguage();
  const [playing, setPlaying] = React.useState(false);
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  const embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
    videoId
  )}?rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(
    window.location.origin
  )}`;

  return (
    <div className="yt-shell">
      <div className="yt-frame">
        {playing && embeddable ? (
          <iframe
            src={embedUrl}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <>
            {thumbnail ? (
              <img className="yt-poster" src={thumbnail} alt="" loading="lazy" />
            ) : null}
            <div className="yt-poster-shade" />
            {embeddable ? (
              <button
                type="button"
                className="yt-play"
                onClick={() => setPlaying(true)}
                aria-label={t("transcribe.ytPlayPreview")}
              >
                <Icon name="play" size={22} />
              </button>
            ) : (
              <div className="yt-not-embeddable">
                <Icon name="youtube" size={22} />
                <span>{t("transcribe.ytNotEmbeddable")}</span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="yt-meta">
        <span className="yt-badge">
          <Icon name="youtube" size={13} />
          {t("transcribe.ytSource")}
        </span>
        <strong className="yt-title">{title}</strong>
        <a
          className="yt-link"
          href={watchUrl}
          target="_blank"
          rel="noreferrer noopener"
        >
          {t("transcribe.ytOpen")}
          <Icon name="arrow-up-right" size={12} />
        </a>
      </div>
      <div className="yt-facts">
        {durationSeconds > 0 && (
          <span className="mono">{formatDuration(durationSeconds)}</span>
        )}
        {channelTitle && <span>{channelTitle}</span>}
        {!embeddable && <span>{t("transcribe.ytNotEmbeddable")}</span>}
      </div>
    </div>
  );
}
