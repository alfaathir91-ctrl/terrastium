import React from "react";
import { useLanguage } from "../hooks/useLanguage";

type Segment = { start: number; end: number; text: string };

export type HighlightClip = {
  start: number;
  end: number;
  title: string;
  hook: string;
  reason: string;
  virality: number;
  emoji: string;
  keywords: string[];
};

type Clip = HighlightClip;

type Props = {
  segments: Segment[];
  duration: number;
  onPreview: (start: number, end: number) => void;
  onExport?: (clip: HighlightClip) => void;
  onExportMulti?: (clips: HighlightClip[]) => void;
  onEdit?: (clip: HighlightClip) => void;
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
  onExportMulti,
  onEdit,
}: Props) {
  const { t } = useLanguage();
  const [clips, setClips] = React.useState<Clip[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState("");
  const [remaining, setRemaining] = React.useState<number | null>(null);
  const [copiedIndex, setCopiedIndex] = React.useState<number | null>(null);
  const [trimTarget, setTrimTarget] = React.useState<number | null>(null);
  const [trimValues, setTrimValues] = React.useState<{ [key: number]: { start: number; end: number } }>({});
  const [selectedClips, setSelectedClips] = React.useState<Set<number>>(new Set());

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

  function getTrim(clip: Clip) {
    const saved = trimValues[clip.start];
    return saved ? { start: saved.start, end: saved.end } : { start: clip.start, end: clip.end };
  }

  function startTrim(index: number) {
    const clip = clips[index];
    setTrimTarget(index);
    setTrimValues((prev) => ({
      ...prev,
      [clip.start]: getTrim(clip),
    }));
  }

  function updateTrim(field: "start" | "end", value: number) {
    if (trimTarget === null) return;
    const clip = clips[trimTarget];
    const cur = getTrim(clip);
    const next = { ...cur, [field]: Math.max(0, Math.min(duration, value)) };
    if (next.end - next.start < 1) return;
    setTrimValues((prev) => ({ ...prev, [clip.start]: next }));
  }

  function applyTrim() {
    if (trimTarget === null) return;
    const clip = clips[trimTarget];
    const next = getTrim(clip);
    setClips((list) =>
      list.map((c) => (c.start === clip.start ? { ...c, start: next.start, end: next.end } : c))
    );
    setTrimTarget(null);
  }

  function cancelTrim() {
    setTrimTarget(null);
  }

  function toggleSelect(clip: Clip) {
    setSelectedClips((prev) => {
      const next = new Set(prev);
      if (next.has(clip.start)) next.delete(clip.start);
      else next.add(clip.start);
      return next;
    });
  }

  function selectAll() {
    setSelectedClips(new Set(clips.map((c) => c.start)));
  }

  function selectNone() {
    setSelectedClips(new Set());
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
          {selectedClips.size > 0 && (
            <>
              <span className="muted tiny">
                {selectedClips.size} {t("highlights.selected")}
              </span>
              <button
                type="button"
                className="btn ghost"
                onClick={selectNone}
              >
                {t("highlights.selectNone")}
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => onExportMulti?.(
                  clips.filter((c) => selectedClips.has(c.start))
                )}
                disabled={loading}
              >
                {t("highlights.exportSelected")}
              </button>
            </>
          )}
          {selectedClips.size === 0 && (
            <button
              type="button"
              className="btn ghost"
              onClick={selectAll}
              disabled={loading || clips.length === 0}
            >
              {t("highlights.selectAll")}
            </button>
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
          {clips.map((clip, index) => {
            const isTrimming = trimTarget === index;
            const { start: tStart, end: tEnd } = getTrim(clip);
            return (
              <li
                className={`highlight ${isTrimming ? "trimming" : ""} ${
                  selectedClips.has(clip.start) ? "selected" : ""
                }`}
                key={`${clip.start}-${clip.end}-${index}`}
              >
                <label className="clip-select">
                  <input
                    type="checkbox"
                    checked={selectedClips.has(clip.start)}
                    onChange={() => toggleSelect(clip)}
                    disabled={isTrimming}
                  />
                </label>
                <div className="highlight-top">
                  <span className="mono">
                    {formatTime(tStart)} – {formatTime(tEnd)}
                  </span>
                  <span className="muted tiny">
                    {Math.max(1, Math.round(tEnd - tStart))}s
                  </span>
                  <span className="virality-badge">
                    {clip.emoji || "🎯"} {clip.virality}%
                  </span>
                </div>
                <strong>{clip.title}</strong>
                {clip.hook && <p className="hook">“{clip.hook}”</p>}
                {clip.reason && (
                  <p className="muted tiny">
                    {t("highlights.reason")}: {clip.reason}
                  </p>
                )}
                {clip.keywords.length > 0 && (
                  <div className="keyword-chips">
                    {clip.keywords.map((kw) => (
                      <span key={kw} className="keyword-chip">{kw}</span>
                    ))}
                  </div>
                )}
                <div className="tool-actions">
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => onPreview(tStart, tEnd)}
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
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => startTrim(index)}
                  >
                    {isTrimming ? t("highlights.doneTrim") : t("highlights.trim")}
                  </button>
                  {isTrimming && (
                    <div className="trim-editor">
                      <div className="trim-row">
                        <label>{t("highlights.trimStart")}</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max={duration}
                          value={tStart}
                          onChange={(e) => updateTrim("start", Number(e.target.value))}
                          className="trim-input"
                        />
                      </div>
                      <div className="trim-row">
                        <label>{t("highlights.trimEnd")}</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max={duration}
                          value={tEnd}
                          onChange={(e) => updateTrim("end", Number(e.target.value))}
                          className="trim-input"
                        />
                      </div>
                      <div className="trim-actions">
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={cancelTrim}
                        >
                          {t("highlights.cancel")}
                        </button>
                        <button
                          type="button"
                          className="btn primary"
                          onClick={applyTrim}
                        >
                          {t("highlights.apply")}
                        </button>
                      </div>
                    </div>
                  )}
                  {onEdit && (
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => onEdit({ ...clip, start: tStart, end: tEnd })}
                    >
                      Edit
                    </button>
                  )}
                  {onExport && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onExport({ ...clip, start: tStart, end: tEnd })}
                    >
                      {t("export.clipButton")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
