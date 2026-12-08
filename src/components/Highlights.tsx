import React from "react";
import { useLanguage } from "../hooks/useLanguage";

type Segment = { start: number; end: number; text: string };

export type HighlightClip = {
  start: number;
  end: number;
  title: string;
  hook: string;
  reason: string;
};

type Clip = HighlightClip;

type Props = {
  segments: Segment[];
  duration: number;
  onPreview: (start: number, end: number) => void;
  onExport?: (clip: HighlightClip) => void;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function Highlights({
  segments,
  duration,
  onPreview,
  onExport,
}: Props) {
  const { t } = useLanguage();
  const [clips, setClips] = React.useState<Clip[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState("");
  const [remaining, setRemaining] = React.useState<number | null>(null);
  const [copiedIndex, setCopiedIndex] = React.useState<number | null>(null);

  async function findHighlights() {
    if (loading) return;
    setLoading(true);
    setError("");
    setLoaded(false);

    try {
      const res = await fetch("/api/highlights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ duration, segments }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(
          res.status === 429
            ? t("highlights.errorQuota")
            : data?.detail || data?.error || t("highlights.error")
        );
        return;
      }

      setClips(Array.isArray(data.clips) ? (data.clips as Clip[]) : []);
      if (typeof data.highlight_remaining === "number") {
        setRemaining(data.highlight_remaining);
      }
      setLoaded(true);
    } catch {
      setError(t("highlights.error"));
    } finally {
      setLoading(false);
    }
  }

  async function copyHook(clip: Clip, index: number) {
    if (!clip.hook) return;
    try {
      await navigator.clipboard.writeText(clip.hook);
      setCopiedIndex(index);
      window.setTimeout(() => setCopiedIndex(null), 1500);
    } catch {
      setError(t("highlights.error"));
    }
  }

  return (
    <div className="highlights">
      <div className="highlights-head">
        <div>
          <h4>{t("highlights.title")}</h4>
          <span className="muted tiny">{t("highlights.hint")}</span>
        </div>
        <div className="tool-actions">
          {remaining !== null && (
            <span className="muted tiny">
              {remaining} {t("highlights.quota")}
            </span>
          )}
          <button
            type="button"
            className="btn"
            onClick={findHighlights}
            disabled={loading}
          >
            {loading ? t("highlights.finding") : t("highlights.button")}
          </button>
        </div>
      </div>

      {loading && (
        <div className="status">
          <span className="spinner" /> {t("highlights.finding")}
        </div>
      )}

      {error && <p className="status error">{error}</p>}

      {loaded && clips.length === 0 && !error && (
        <p className="muted">{t("highlights.empty")}</p>
      )}

      {clips.length > 0 && (
        <ul className="highlight-list">
          {clips.map((clip, index) => (
            <li className="highlight" key={`${clip.start}-${clip.end}-${index}`}>
              <div className="highlight-top">
                <span className="mono">
                  {formatTime(clip.start)} – {formatTime(clip.end)}
                </span>
                <span className="muted tiny">
                  {Math.max(1, Math.round(clip.end - clip.start))}s
                </span>
              </div>
              <strong>{clip.title}</strong>
              {clip.hook && <p className="hook">“{clip.hook}”</p>}
              {clip.reason && (
                <p className="muted tiny">
                  {t("highlights.reason")}: {clip.reason}
                </p>
              )}
              <div className="tool-actions">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => onPreview(clip.start, clip.end)}
                >
                  {t("highlights.preview")}
                </button>
                {clip.hook && (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => copyHook(clip, index)}
                  >
                    {copiedIndex === index
                      ? t("highlights.copied")
                      : t("highlights.copyHook")}
                  </button>
                )}
                {onExport && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onExport(clip)}
                  >
                    {t("export.clipButton")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
