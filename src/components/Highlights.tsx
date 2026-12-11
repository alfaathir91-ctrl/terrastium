import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";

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
  signals?: string[];
  origin?: "ai" | "heuristic";
};

type Clip = HighlightClip;

type Props = {
  segments: Segment[];
  duration: number;
  language?: string | null;
  highlightRemaining?: number | null;
  autoRun?: boolean;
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

function viralityValue(score: number) {
  if (!Number.isFinite(score)) return 1;
  return Math.max(1, Math.min(100, Math.round(score)));
}

function viralityBand(score: number): "low" | "mid" | "high" | "top" {
  const value = viralityValue(score);
  if (value >= 90) return "top";
  if (value >= 70) return "high";
  if (value >= 40) return "mid";
  return "low";
}

const WEAK_HASHTAGS = new Set([
  "need", "want", "get", "make", "just", "know", "think", "say", "go",
  "come", "see", "look", "thing", "things", "people", "time", "way",
  "day", "one", "two", "really", "much", "every", "some", "your",
  "our", "their", "this", "that", "with", "from", "have", "has", "had",
]);

function hashtagsFor(clip: HighlightClip): string[] {
  const unique = new Set<string>();
  for (const keyword of clip.keywords) {
    const clean = keyword.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
    if (clean.length > 2 && !WEAK_HASHTAGS.has(clean)) {
      unique.add(`#${clean}`);
    }
  }
  // Stable platform tags. No invented trend metrics.
  unique.add("#shorts");
  unique.add("#fyp");
  if (viralityValue(clip.virality) >= 70) unique.add("#viral");
  return [...unique].slice(0, 8);
}

function hashtagsText(clip: HighlightClip) {
  return hashtagsFor(clip).join(" ");
}

function buildCaption(clip: HighlightClip) {
  return [clip.hook || clip.title, hashtagsText(clip)].filter(Boolean).join("\n\n");
}

export default function Highlights({
  segments,
  duration,
  language,
  highlightRemaining,
  autoRun,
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
  const [remaining, setRemaining] = React.useState<number | null>(
    typeof highlightRemaining === "number" ? highlightRemaining : null
  );
  React.useEffect(() => {
    if (typeof highlightRemaining === "number") {
      setRemaining(highlightRemaining);
    }
  }, [highlightRemaining]);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [source, setSource] = React.useState<"ai" | "mixed" | "heuristic" | "">("");
  const [clipCount, setClipCount] = React.useState(3);
  const [durationPreset, setDurationPreset] = React.useState<
    "short" | "medium" | "long"
  >("medium");
  const [focus, setFocus] = React.useState("");
  const [trimTarget, setTrimTarget] = React.useState<number | null>(null);
  const [trimValues, setTrimValues] = React.useState<{ [key: number]: { start: number; end: number } }>({});
  const [selectedClips, setSelectedClips] = React.useState<Set<number>>(new Set());
  const [moreLoading, setMoreLoading] = React.useState(false);
  const [moreInfo, setMoreInfo] = React.useState("");
  const autoRanRef = React.useRef(false);

  React.useEffect(() => {
    if (!autoRun || autoRanRef.current) return;
    autoRanRef.current = true;
    if (remaining === 0) {
      setError(t("highlights.errorQuota"));
      return;
    }
    void findHighlights();
    // Run once per mounted result; later refreshes stay manual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun]);

  async function findHighlights() {
    if (loading || moreLoading) return;
    if (remaining === 0) {
      setError(t("highlights.errorQuota"));
      return;
    }
    setLoading(true);
    setError("");
    setLoaded(false);
    setSource("");
    setSelectedClips(new Set());
    setTrimTarget(null);
    setTrimValues({});
    setMoreInfo("");

    try {
      const res = await fetch("/api/highlights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          duration,
          segments,
          language: language || undefined,
          count: clipCount,
          duration_preset: durationPreset,
          focus: focus.trim() || undefined,
        }),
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
      if (data.source === "ai" || data.source === "mixed" || data.source === "heuristic") {
        setSource(data.source);
      }
      setLoaded(true);
    } catch {
      setError(t("highlights.error"));
    } finally {
      setLoading(false);
    }
  }

  async function findMore() {
    if (loading || moreLoading || clips.length === 0) return;
    if (remaining === 0) {
      setError(t("highlights.errorQuota"));
      return;
    }
    setMoreLoading(true);
    setMoreInfo("");
    setError("");

    try {
      const res = await fetch("/api/highlights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          duration,
          segments,
          language: language || undefined,
          count: clipCount,
          duration_preset: durationPreset,
          focus: focus.trim() || undefined,
          exclude: clips.map((clip) => ({ start: clip.start, end: clip.end })),
        }),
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

      if (typeof data.highlight_remaining === "number") {
        setRemaining(data.highlight_remaining);
      }

      const incoming = Array.isArray(data.clips) ? (data.clips as Clip[]) : [];
      if (!incoming.length) {
        setMoreInfo(t("highlights.moreEmpty"));
        return;
      }

      const nextClips = [...clips, ...incoming];
      setClips(nextClips);
      setLoaded(true);
      const hasHeuristic = nextClips.some((clip) => clip.origin === "heuristic");
      const hasAi = nextClips.some((clip) => clip.origin !== "heuristic");
      setSource(hasHeuristic ? (hasAi ? "mixed" : "heuristic") : hasAi ? "ai" : "");
    } catch {
      setError(t("highlights.error"));
    } finally {
      setMoreLoading(false);
    }
  }

  async function copyText(text: string, key: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1500);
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

  function toggleSelect(index: number) {
    setSelectedClips((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  function selectAll() {
    setSelectedClips(new Set(clips.map((_, index) => index)));
  }

  function selectNone() {
    setSelectedClips(new Set());
  }

  return (
    <div className="highlights">
      <div className="highlights-head">
        <div className="highlights-title">
          <span className="eyebrow">{t("highlights.eyebrow")}</span>
          <h4>{t("highlights.title")}</h4>
          <span className="muted tiny">{t("highlights.hint")}</span>
        </div>
        <div className="tool-actions highlight-tools">
          {remaining !== null && (
            <span className="quota-pill">
              <Icon name="sparkles" size={13} />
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
                  clips.filter((_, index) => selectedClips.has(index))
                )}
                disabled={loading || moreLoading}
              >
                <Icon name="download" size={15} />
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
              <Icon name="layers" size={15} />
              {t("highlights.selectAll")}
            </button>
          )}
          {clips.length > 0 && (
            <button
              type="button"
              className="btn ghost"
              onClick={findMore}
              disabled={loading || moreLoading || remaining === 0}
            >
              <Icon name="plus" size={15} />
              {moreLoading ? t("highlights.findingMore") : t("highlights.more")}
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            onClick={findHighlights}
            disabled={loading || moreLoading}
          >
            <Icon name="wand" size={15} />
            {loading
              ? t("highlights.finding")
              : clips.length > 0
                ? t("highlights.regenerate")
                : t("highlights.button")}
          </button>
        </div>
      </div>

      {clips.length > 0 && (
        <div className="virality-legend" title={t("highlights.viralityHint")}>
          <span className="virality-legend-title">
            <Icon name="sparkles" size={12} />
            {t("highlights.viralityScale")}
          </span>
          {(["low", "mid", "high", "top"] as const).map((band) => (
            <span key={band} className={`legend-chip band-${band}`}>
              <i />
              {t(`highlights.band.${band}`)}
              <span className="mono">
                {band === "low" ? "1–39" : band === "mid" ? "40–69" : band === "high" ? "70–89" : "90–100"}
              </span>
            </span>
          ))}
          <span className="muted tiny virality-legend-note">
            {t("highlights.viralityHint")}
          </span>
        </div>
      )}

      <div className="clip-options">
        <label className="clip-option">
          <span>{t("highlights.clipCount")}</span>
          <select
            value={clipCount}
            onChange={(event) => setClipCount(Number(event.target.value))}
            disabled={loading || moreLoading}
          >
            <option value={3}>3</option>
            <option value={5}>5</option>
            <option value={8}>8</option>
          </select>
        </label>
        <label className="clip-option">
          <span>{t("highlights.duration")}</span>
          <select
            value={durationPreset}
            onChange={(event) =>
              setDurationPreset(event.target.value as "short" | "medium" | "long")
            }
            disabled={loading || moreLoading}
          >
            <option value="short">{t("highlights.durationShort")}</option>
            <option value="medium">{t("highlights.durationMedium")}</option>
            <option value="long">{t("highlights.durationLong")}</option>
          </select>
        </label>
        <label className="clip-option clip-focus">
          <span>{t("highlights.focus")}</span>
          <input
            type="text"
            value={focus}
            maxLength={120}
            onChange={(event) => setFocus(event.target.value)}
            placeholder={t("highlights.focusPlaceholder")}
            disabled={loading || moreLoading}
          />
        </label>
      </div>

      {loading && (
        <div className="clip-loading">
          <div className="status">
            <span className="spinner" /> {t("highlights.finding")}
          </div>
          <div className="clip-skeletons" aria-hidden="true">
            {[0, 1, 2].map((item) => (
              <div className="clip-skeleton" key={item}>
                <span className="skeleton-line skeleton-line-sm" />
                <span className="skeleton-line skeleton-line-lg" />
                <span className="skeleton-line" />
                <span className="skeleton-line skeleton-line-md" />
                <span className="skeleton-actions" />
              </div>
            ))}
          </div>
        </div>
      )}

      {moreLoading && (
        <div className="status">
          <span className="spinner" /> {t("highlights.findingMore")}
        </div>
      )}

      {error && <p className="status error">{error}</p>}

      {source && source !== "ai" && !loading && !error && (
        <p className="clip-source-note">
          {source === "mixed"
            ? t("highlights.sourceMixed")
            : t("highlights.sourceHeuristic")}
        </p>
      )}

      {moreInfo && !loading && !error && (
        <p className="muted tiny">{moreInfo}</p>
      )}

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
                className={`highlight clip-card ${isTrimming ? "trimming" : ""} ${
                  selectedClips.has(index) ? "selected" : ""
                }`}
                key={`${clip.start}-${clip.end}-${index}`}
              >
                <label className="clip-select" title={t("highlights.selectClip", { n: index + 1 })}>
                  <input
                    type="checkbox"
                    checked={selectedClips.has(index)}
                    onChange={() => toggleSelect(index)}
                    disabled={isTrimming}
                    aria-label={t("highlights.selectClip", { n: index + 1 })}
                  />
                </label>

                <div className="clip-card-top">
                  <span className="clip-rank">{String(index + 1).padStart(2, "0")}</span>
                  <span className="clip-meta mono">
                    {formatTime(tStart)} – {formatTime(tEnd)}
                    <i />
                    {Math.max(1, Math.round(tEnd - tStart))}s
                  </span>
                  <span
                    className={`virality-badge band-${viralityBand(clip.virality)}`}
                    style={
                      { "--score": viralityValue(clip.virality) } as React.CSSProperties
                    }
                    title={t("highlights.viralityHint")}
                  >
                    <Icon name="sparkles" size={12} />
                    {viralityValue(clip.virality)}/100
                    <i className="virality-band-label">
                      {t(`highlights.band.${viralityBand(clip.virality)}`)}
                    </i>
                  </span>
                </div>

                {clip.origin === "heuristic" && (
                  <span className="origin-pill">{t("highlights.heuristicTag")}</span>
                )}

                <div className="clip-title-row">
                  <span className="clip-emoji">{clip.emoji || "🎬"}</span>
                  <strong>{clip.title}</strong>
                </div>

                {clip.hook && (
                  <p className="hook">
                    <span className="quote-mark">“</span>
                    {clip.hook}
                    <span className="quote-mark">”</span>
                  </p>
                )}

                {clip.reason && (
                  <p className="clip-reason">
                    <span className="clip-reason-label">{t("highlights.reason")}</span>
                    {clip.reason}
                  </p>
                )}

                {clip.signals && clip.signals.length > 0 && (
                  <div className="keyword-chips clip-signals">
                    {clip.signals.map((signal) => (
                      <span key={signal} className="keyword-chip signal-chip">
                        {t(`highlights.signal.${signal}`)}
                      </span>
                    ))}
                  </div>
                )}
                {clip.keywords.length > 0 && (
                  <div className="keyword-chips clip-keywords">
                    {clip.keywords.map((kw) => (
                      <span key={kw} className="keyword-chip">{kw}</span>
                    ))}
                  </div>
                )}

                <div className="clip-suggestions">
                  <div className="suggestion-head">
                    <span className="eyebrow">{t("highlights.suggestionTitle")}</span>
                    <span className="muted tiny">{t("highlights.suggestionHint")}</span>
                  </div>
                  <p className="suggestion-caption">{buildCaption(clip)}</p>
                  <div className="keyword-chips suggestion-tags">
                    {hashtagsFor(clip).map((tag) => (
                      <span key={tag} className="hashtag-chip">{tag}</span>
                    ))}
                  </div>
                  <div className="tool-actions suggestion-actions">
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => copyText(hashtagsText(clip), `${index}:tags`)}
                    >
                      <Icon name="captions" size={13} />
                      {copiedKey === `${index}:tags`
                        ? t("highlights.copied")
                        : t("highlights.copyHashtags")}
                    </button>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => copyText(buildCaption(clip), `${index}:post`)}
                    >
                      <Icon name="captions" size={13} />
                      {copiedKey === `${index}:post`
                        ? t("highlights.copied")
                        : t("highlights.copyPost")}
                    </button>
                  </div>
                </div>

                <div className="tool-actions clip-actions">
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => onPreview(tStart, tEnd)}
                  >
                    <Icon name="play" size={14} />
                    {t("highlights.preview")}
                  </button>
                  {onExport && (
                    <button
                      type="button"
                      className="btn primary clip-export"
                      onClick={() => onExport({ ...clip, start: tStart, end: tEnd })}
                    >
                      <Icon name="download" size={14} />
                      {t("export.clipButton")}
                    </button>
                  )}
                  {clip.hook && (
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => copyText(clip.hook, `${index}:hook`)}
                    >
                      <Icon name="captions" size={14} />
                      {copiedKey === `${index}:hook`
                        ? t("highlights.copied")
                        : t("highlights.copyHook")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => copyText(buildCaption(clip), `${index}:caption`)}
                  >
                    <Icon name="captions" size={14} />
                    {copiedKey === `${index}:caption`
                      ? t("highlights.copied")
                      : t("highlights.copyCaption")}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => startTrim(index)}
                  >
                    <Icon name="scissors" size={14} />
                    {isTrimming ? t("highlights.doneTrim") : t("highlights.trim")}
                  </button>
                  {onEdit && (
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => onEdit({ ...clip, start: tStart, end: tEnd })}
                    >
                      <Icon name="wand" size={14} />
                      {t("highlights.edit")}
                    </button>
                  )}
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
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
