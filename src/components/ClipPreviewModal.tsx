import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";

type Props = {
  start: number;
  end: number;
  title?: string | null;
  youtubeId?: string | null;
  embeddable?: boolean;
  videoUrl?: string | null;
  audioUrl?: string | null;
  onClose: () => void;
  /** Opens the export flow for the previewed clip, when exporting is possible. */
  onExport?: () => void;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * In-place clip preview. Opens over the current view so playback is always
 * visible, starting at the clip's first second and stopping at its end.
 * YouTube sources use the privacy-enhanced embed with start/end/autoplay;
 * local sources play through a native video/audio element.
 */
export default function ClipPreviewModal({
  start,
  end,
  title,
  youtubeId,
  embeddable = true,
  videoUrl,
  audioUrl,
  onClose,
  onExport,
}: Props) {
  const { t } = useLanguage();
  const mediaRef = React.useRef<HTMLMediaElement | null>(null);
  const startRef = React.useRef(start);
  const endRef = React.useRef(end);
  startRef.current = start;
  endRef.current = end;

  const useEmbed = Boolean(youtubeId && embeddable);
  const useVideo = !useEmbed && Boolean(videoUrl);
  const useAudio = !useEmbed && !useVideo && Boolean(audioUrl);
  const available = useEmbed || useVideo || useAudio;

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Seek the native element as soon as metadata is ready; the clip end is
  // enforced in onTimeUpdate below.
  React.useEffect(() => {
    if (useEmbed || !available) return;
    const el = mediaRef.current;
    if (!el) return;
    const seekAndPlay = () => {
      try {
        el.currentTime = Math.max(0, startRef.current);
      } catch {
        // ignore
      }
      void el.play().catch(() => {
        // Autoplay may be blocked; controls stay visible for manual play.
      });
    };
    if (el.readyState >= 1) seekAndPlay();
    else el.addEventListener("loadedmetadata", seekAndPlay, { once: true });
    return () => el.removeEventListener("loadedmetadata", seekAndPlay);
  }, [available, useEmbed, videoUrl, audioUrl]);

  function onTimeUpdate(event: React.SyntheticEvent<HTMLMediaElement>) {
    const el = event.currentTarget;
    if (el.currentTime < startRef.current - 0.5) {
      try {
        el.currentTime = startRef.current;
      } catch {
        // ignore
      }
      return;
    }
    if (el.currentTime >= endRef.current) {
      el.pause();
    }
  }

  const embedSrc = youtubeId
    ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
        youtubeId
      )}?start=${Math.max(0, Math.floor(start))}&end=${Math.max(
        1,
        Math.ceil(end)
      )}&autoplay=1&rel=0&modestbranding=1&playsinline=1`
    : "";
  const watchUrl = youtubeId
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(
        youtubeId
      )}&t=${Math.max(0, Math.floor(start))}s`
    : "";

  const duration = Math.max(1, Math.round(end - start));

  return (
    <div
      className="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal glass preview-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-modal-title"
      >
        <header className="modal-head">
          <div className="modal-head-copy preview-head-text">
            <span className="modal-kicker">{t("highlights.preview")}</span>
            <h3 id="preview-modal-title" title={title || undefined}>
              {title || t("preview.title")}
            </h3>
            <span className="modal-sub mono">
              <Icon name="clock" size={12} />
              {formatTime(start)} – {formatTime(end)} · {duration}s
            </span>
          </div>
          <button
            type="button"
            className="icon-btn modal-close"
            onClick={onClose}
            aria-label={t("preview.close")}
            title={t("preview.close")}
          >
            <Icon name="close" size={16} />
          </button>
        </header>

        {available ? (
          <div className="preview-stage">
            {useEmbed ? (
              <iframe
                key={`${youtubeId}-${Math.floor(start)}`}
                src={embedSrc}
                title={title || t("preview.title")}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            ) : useVideo ? (
              <video
                ref={mediaRef as React.RefObject<HTMLVideoElement>}
                src={videoUrl ?? undefined}
                controls
                autoPlay
                playsInline
                preload="auto"
                onTimeUpdate={onTimeUpdate}
              />
            ) : (
              <div className="preview-audio">
                <span className="preview-audio-icon">
                  <Icon name="waveform" size={28} />
                </span>
                <audio
                  ref={mediaRef as React.RefObject<HTMLAudioElement>}
                  src={audioUrl ?? undefined}
                  controls
                  autoPlay
                  preload="auto"
                  onTimeUpdate={onTimeUpdate}
                />
              </div>
            )}
          </div>
        ) : (
          <p className="status error">{t("preview.unavailable")}</p>
        )}

        <div className="tool-actions modal-actions">
          {watchUrl && (
            <a
              className="btn ghost"
              href={watchUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              <Icon name="youtube" size={15} />
              {t("preview.openYoutube")}
            </a>
          )}
          {onExport && (
            <button type="button" className="btn primary" onClick={onExport}>
              <Icon name="download" size={15} />
              {t("export.clipButton")}
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("preview.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
