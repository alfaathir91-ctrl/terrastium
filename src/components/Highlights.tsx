import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";
import TimeLeft from "./TimeLeft";
import {
  highlightSeconds,
  highlightWaves,
  loadRates,
  recordStage,
} from "../lib/timeEstimate";
import { buildCaption, hashtagsFor, hashtagsText } from "../lib/postKit";
import type {
  BadVisualRange,
  ObjectProfileEntry,
} from "../lib/clipIntelligence";

type Segment = { start: number; end: number; text: string };

export type HighlightClip = {
  start: number;
  end: number;
  title: string;
  hook: string;
  /** On-screen title from the AI editor. */
  headline?: string;
  reason: string;
  virality: number;
  emoji: string;
  keywords: string[];
  /** Short b-roll idea from the AI. */
  visual?: string;
  /** Structured assessment from the AI, when it returned one. */
  context?: string;
  moment?: string;
  hookReason?: string;
  payoff?: string;
  standaloneWhy?: string;
  engagement?: string[];
  weaknesses?: string[];
  confidence?: number;
  /** AI breakdown of the clip's score, when the model returned it. */
  subScores?: {
    hook?: number;
    flow?: number;
    value?: number;
    emotion?: number;
  };
  signals?: string[];
  origin?: "ai" | "heuristic";
};

type Clip = HighlightClip;

type Props = {
  segments: Segment[];
  duration: number;
  language?: string | null;
  highlightRemaining?: number | null;
  initialClipCount?: number;
  initialFocus?: string;
  scenes?: number[];
  badVisual?: BadVisualRange[];
  energyProfile?: number[];
  poseProfile?: number[];
  objects?: ObjectProfileEntry[];
  autoRun?: boolean;
  /** Skip the local result cache, e.g. when the user asks for a fresh roll. */
  force?: boolean;
  onPreview: (start: number, end: number, title?: string) => void;
  onExport?: (clip: HighlightClip) => void;
  onExportMulti?: (clips: HighlightClip[]) => void;
  /** Link to a moment in the original video, for clips found from a link. */
  watchUrl?: (start: number) => string;
  onClipsChange?: (clips: HighlightClip[]) => void;
  onGoImport?: () => void;
  /** False when no media player is mounted (nothing to preview). */
  canPreview?: boolean;
  /** Restored clips from a persisted session; skips the auto-run API call. */
  initialClips?: HighlightClip[];
  /** Visual for clip cards: YouTube/source poster image. */
  poster?: string | null;
  /** Local object URL (or stream URL) used to grab a frame per clip. */
  mediaUrl?: string | null;
  mediaKind?: "audio" | "video" | "youtube" | null;
  /** Layout actually used by the last export of each clip (keyed start-end). */
  /** Reports when a search for clips starts and ends. */
  onSearching?: (searching: boolean) => void;
  clipLayouts?: Record<string, string>;
};

/**
 * 9:16 clip poster: a real frame from the source video when one can be
 * grabbed, the YouTube thumbnail when there is one, otherwise a waveform
 * placeholder for audio-only sources.
 */
function ClipThumb({
  start,
  end,
  poster,
  mediaUrl,
  mediaKind,
  onPlay,
  playLabel,
  score,
}: {
  start: number;
  end: number;
  poster?: string | null;
  mediaUrl?: string | null;
  mediaKind?: "audio" | "video" | "youtube" | null;
  onPlay?: () => void;
  playLabel: string;
  score: number;
}) {
  const [src, setSrc] = React.useState<string | null>(poster || null);
  const thumbRef = React.useRef<HTMLButtonElement | null>(null);
  const [inView, setInView] = React.useState(false);

  // Decode a frame only once the card is actually visible: many clips of a
  // long video would otherwise open one video decoder per card at once.
  React.useEffect(() => {
    const node = thumbRef.current;
    if (!node || inView) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [inView]);

  React.useEffect(() => {
    const canGrabFrame =
      Boolean(mediaUrl) &&
      (mediaKind === "video" || mediaKind === "youtube") &&
      inView;
    if (!canGrabFrame) {
      setSrc(poster || null);
      return;
    }
    let cancelled = false;
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "metadata";
    video.crossOrigin = "anonymous";
    video.src = mediaUrl as string;
    const fallback = () => {
      if (!cancelled) setSrc(poster || null);
    };
    const onLoaded = () => {
      if (!cancelled) video.currentTime = Math.max(0, start);
    };
    const onSeeked = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 360;
        canvas.height = 640;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const sw = video.videoWidth;
        const sh = video.videoHeight;
        if (!sw || !sh) return;
        const target = canvas.width / canvas.height;
        let sx = 0;
        let sy = 0;
        let cw = sw;
        let ch = sh;
        if (sw / sh > target) {
          cw = sh * target;
          sx = (sw - cw) / 2;
        } else {
          ch = sw / target;
          sy = (sh - ch) / 2;
        }
        ctx.drawImage(video, sx, sy, cw, ch, 0, 0, canvas.width, canvas.height);
        setSrc(canvas.toDataURL("image/jpeg", 0.72));
      } catch {
        // Tainted canvas or decode error: keep the poster/placeholder.
        fallback();
      }
      video.removeAttribute("src");
      video.load();
    };
    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("seeked", onSeeked, { once: true });
    // The per-clip frame is optional: the poster covers errors.
    video.addEventListener("error", fallback, { once: true });
    return () => {
      cancelled = true;
      video.removeAttribute("src");
      video.load();
    };
  }, [poster, mediaUrl, mediaKind, start, inView]);

  const durationLabel = formatTime(Math.max(1, Math.round(end - start)));
  return (
    <button
      type="button"
      ref={thumbRef}
      className="clip-thumb"
      onClick={onPlay}
      aria-label={playLabel}
      title={playLabel}
      disabled={!onPlay}
    >
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" />
      ) : (
        <span className="clip-thumb-wave" aria-hidden="true">
          {Array.from({ length: 7 }).map((_, i) => (
            <i key={i} style={{ "--i": i } as React.CSSProperties} />
          ))}
        </span>
      )}
      <span className="clip-thumb-shade" aria-hidden="true" />
      <span className="clip-thumb-play" aria-hidden="true">
        <Icon name="play" size={20} />
      </span>
      <span
        className="score-ring"
        style={{ "--score": score } as React.CSSProperties}
        aria-hidden="true"
      >
        <b>{score}</b>
      </span>
      <span className="clip-thumb-meta mono" aria-hidden="true">
        {durationLabel}
      </span>
    </button>
  );
}

type CachedHighlights = {
  clips: Clip[];
  source: "ai" | "mixed" | "heuristic" | "";
};

// Survives Highlights remounts (settings changes) inside the same page.
const HIGHLIGHT_CACHE = new Map<string, CachedHighlights>();
const HIGHLIGHT_CACHE_MAX = 8;

function rememberHighlights(
  key: string,
  clips: Clip[],
  source: CachedHighlights["source"]
) {
  if (!clips.length) return;
  if (HIGHLIGHT_CACHE.size >= HIGHLIGHT_CACHE_MAX) {
    const oldest = HIGHLIGHT_CACHE.keys().next().value;
    if (oldest !== undefined) HIGHLIGHT_CACHE.delete(oldest);
  }
  HIGHLIGHT_CACHE.set(key, { clips, source });
}

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function viralityValue(score: number) {
  if (!Number.isFinite(score)) return 1;
  return Math.max(1, Math.min(100, Math.round(score)));
}

export default function Highlights({
  segments,
  duration,
  language,
  highlightRemaining,
  initialClipCount = 5,
  initialFocus = "",
  scenes,
  badVisual,
  energyProfile,
  poseProfile,
  objects,
  autoRun,
  force,
  onPreview,
  onExport,
  onExportMulti,
  watchUrl,
  onClipsChange,
  onSearching,
  onGoImport,
  canPreview = true,
  initialClips,
  poster,
  mediaUrl,
  mediaKind,
  clipLayouts,
}: Props) {
  const { t } = useLanguage();
  const [clips, setClips] = React.useState<Clip[]>(() => initialClips ?? []);

  React.useEffect(() => {
    onClipsChange?.(clips);
  }, [clips, onClipsChange]);
  const [loading, setLoading] = React.useState(false);
  React.useEffect(() => {
    onSearching?.(loading);
    return () => onSearching?.(false);
  }, [loading, onSearching]);
  const [loaded, setLoaded] = React.useState(() => Boolean(initialClips?.length));
  const [error, setError] = React.useState("");
  const [remaining, setRemaining] = React.useState<number | null>(
    typeof highlightRemaining === "number" ? highlightRemaining : null
  );
  const [unlimited, setUnlimited] = React.useState(false);
  React.useEffect(() => {
    if (typeof highlightRemaining === "number") {
      setRemaining(highlightRemaining);
    }
  }, [highlightRemaining]);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [source, setSource] = React.useState<"ai" | "mixed" | "heuristic" | "">("");
  const [clipCount, setClipCount] = React.useState(initialClipCount);
  React.useEffect(() => {
    setClipCount(initialClipCount);
  }, [initialClipCount]);
  const [focus, setFocus] = React.useState(initialFocus);
  React.useEffect(() => {
    setFocus(initialFocus);
  }, [initialFocus]);
  const [selectedClips, setSelectedClips] = React.useState<Set<number>>(new Set());
  const [sortMode, setSortMode] = React.useState<"ai" | "score" | "time">("ai");
  const [moreLoading, setMoreLoading] = React.useState(false);
  const [moreInfo, setMoreInfo] = React.useState("");
  const [unread, setUnread] = React.useState<{ n: number; total: number } | null>(
    null
  );
  const autoRanRef = React.useRef(false);

  React.useEffect(() => {
    if (initialClips?.length) return;
    if (!autoRun || autoRanRef.current) return;
    autoRanRef.current = true;
    if (remaining === 0 && !unlimited) {
      setError(t("highlights.errorQuota"));
      return;
    }
    void findHighlights(force);
    // Run once per mounted result; later refreshes stay manual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun]);

  function cacheKeyFor() {
    const text = segments
      .map(
        (item) =>
          `${item.start.toFixed(1)}-${item.end.toFixed(1)}:${item.text}`
      )
      .join("|");
    let hash = 5381;
    for (let i = 0; i < text.length; i++) {
      hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
    }
    return `${hash}:${duration.toFixed(1)}:${clipCount}:${focus
      .trim()
      .toLowerCase()}:${scenes?.length || 0}:${badVisual?.length || 0}:${energyProfile?.length || 0}:${poseProfile?.length || 0}:${objects?.length || 0}`;
  }

  const transcriptChars = React.useMemo(
    () => segments.reduce((sum, item) => sum + item.text.length, 0),
    [segments]
  );
  const searchSeconds = React.useMemo(
    () => highlightSeconds(clipCount, duration, loadRates(), transcriptChars),
    // Loading flags: a finished search improves the next estimate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clipCount, duration, transcriptChars, loading, moreLoading]
  );
  function learnSearchTime(startedAt: number) {
    recordStage(
      "highlights",
      (performance.now() - startedAt) / 1000,
      highlightWaves(clipCount, duration, transcriptChars)
    );
  }

  async function findHighlights(bypassCache = false) {
    if (loading || moreLoading) return;
    const cacheKey = cacheKeyFor();
    if (!bypassCache) {
      const cached = HIGHLIGHT_CACHE.get(cacheKey);
      if (cached) {
        setError("");
        setMoreInfo("");
        setSelectedClips(new Set());
        setClips(cached.clips);
        setSource(cached.source);
        setLoaded(true);
        return;
      }
    }
    if (remaining === 0 && !unlimited) {
      setError(t("highlights.errorQuota"));
      return;
    }
    setLoading(true);
    setError("");
    setLoaded(false);
    setSource("");
    setUnread(null);
    setSelectedClips(new Set());
    setMoreInfo("");

    const startedAt = performance.now();
    try {
      const res = await fetch("/api/highlights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          duration,
          segments,
          language: language || undefined,
          count: clipCount,
          focus: focus.trim() || undefined,
          scenes: scenes?.length ? scenes : undefined,
          badVisual: badVisual?.length ? badVisual : undefined,
          energy: energyProfile?.length ? energyProfile : undefined,
          pose: poseProfile?.length ? poseProfile : undefined,
          objects: objects?.length ? objects : undefined,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(
          data?.code === "AI_DAILY_LIMIT"
            ? t("transcribe.errorAiLimit")
            : res.status === 429
            ? t("highlights.errorQuota")
            : data?.detail || data?.error || t("highlights.error")
        );
        return;
      }

      learnSearchTime(startedAt);
      const incoming = Array.isArray(data.clips) ? (data.clips as Clip[]) : [];
      const nextSource: CachedHighlights["source"] =
        data.source === "ai" ||
        data.source === "mixed" ||
        data.source === "heuristic"
          ? data.source
          : "";
      setClips(incoming);
      const skipped = Number(data.discovery?.windowsUnread) || 0;
      setUnread(
        skipped > 0
          ? { n: skipped, total: Number(data.discovery?.windowsTotal) || skipped }
          : null
      );
      if (typeof data.highlight_remaining === "number") {
        setRemaining(data.highlight_remaining);
      }
      if (data.unlimited === true) setUnlimited(true);
      setSource(nextSource);
      setLoaded(true);
      rememberHighlights(cacheKey, incoming, nextSource);
    } catch {
      setError(t("highlights.error"));
    } finally {
      setLoading(false);
    }
  }

  async function findMore() {
    if (loading || moreLoading || clips.length === 0) return;
    if (remaining === 0 && !unlimited) {
      setError(t("highlights.errorQuota"));
      return;
    }
    setMoreLoading(true);
    setMoreInfo("");
    setError("");

    const startedAt = performance.now();
    try {
      const res = await fetch("/api/highlights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          duration,
          segments,
          language: language || undefined,
          count: clipCount,
          focus: focus.trim() || undefined,
          scenes: scenes?.length ? scenes : undefined,
          badVisual: badVisual?.length ? badVisual : undefined,
          energy: energyProfile?.length ? energyProfile : undefined,
          pose: poseProfile?.length ? poseProfile : undefined,
          objects: objects?.length ? objects : undefined,
          exclude: clips.map((clip) => ({ start: clip.start, end: clip.end })),
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(
          data?.code === "AI_DAILY_LIMIT"
            ? t("transcribe.errorAiLimit")
            : res.status === 429
            ? t("highlights.errorQuota")
            : data?.detail || data?.error || t("highlights.error")
        );
        return;
      }

      if (typeof data.highlight_remaining === "number") {
        setRemaining(data.highlight_remaining);
      }
      if (data.unlimited === true) setUnlimited(true);

      learnSearchTime(startedAt);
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

  const orderedEntries = clips
    .map((clip, index) => ({ clip, index }))
    .sort((a, b) =>
      sortMode === "score"
        ? viralityValue(b.clip.virality) - viralityValue(a.clip.virality)
        : sortMode === "time"
          ? a.clip.start - b.clip.start
          : a.index - b.index
    );

  return (
    <div className="highlights">
      <div className="clip-toolbar">
        <label className="clip-option">
          <span>{t("highlights.sort")}</span>
          <select
            value={sortMode}
            onChange={(event) =>
              setSortMode(event.target.value as "ai" | "score" | "time")
            }
            disabled={loading || moreLoading || clips.length === 0}
          >
            <option value="ai">{t("highlights.sortAi")}</option>
            <option value="score">{t("highlights.sortScore")}</option>
            <option value="time">{t("highlights.sortTime")}</option>
          </select>
        </label>
        <label className="clip-option">
          <span>{t("highlights.clipCount")}</span>
          <select
            value={clipCount}
            onChange={(event) => setClipCount(Number(event.target.value))}
            disabled={loading || moreLoading}
          >
            {[5, 10, 15, 20, 25].map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={clips.length > 0 ? "btn ghost" : "btn primary"}
          onClick={() => findHighlights(clips.length > 0)}
          disabled={loading || moreLoading}
        >
          <Icon name="rotate-ccw" size={15} />
          {loading
            ? t("highlights.finding")
            : clips.length > 0
              ? t("highlights.regenerate")
              : t("highlights.button")}
        </button>
        {clips.length > 0 && (
          <button
            type="button"
            className="btn ghost"
            onClick={findMore}
            disabled={loading || moreLoading || (!unlimited && remaining === 0)}
          >
            <Icon name="plus" size={15} />
            {moreLoading ? t("highlights.findingMore") : t("highlights.more")}
          </button>
        )}

        {clips.length > 1 && onExportMulti && (
          <div className="clip-toolbar-export">
            <button
              type="button"
              className="btn ghost"
              onClick={selectedClips.size > 0 ? selectNone : selectAll}
              disabled={loading}
            >
              {selectedClips.size > 0
                ? t("highlights.selectNone")
                : t("highlights.selectAll")}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                onExportMulti(
                  selectedClips.size > 0
                    ? clips.filter((_, index) => selectedClips.has(index))
                    : clips
                )
              }
              disabled={loading || moreLoading}
            >
              <Icon name="download" size={15} />
              {selectedClips.size > 0
                ? t("highlights.exportCount", { n: selectedClips.size })
                : t("highlights.exportAll", { n: clips.length })}
            </button>
          </div>
        )}
      </div>

      {moreLoading && (
        <div className="status" role="status">
          <span className="spinner" /> {t("highlights.findingMore")}
          <TimeLeft seconds={searchSeconds} />
        </div>
      )}

      {loading && (
        <div className="clip-loading" aria-busy="true">
          <div className="status" role="status">
            <span className="spinner" /> {t("highlights.finding")}
            <TimeLeft seconds={searchSeconds} />
          </div>
          <div className="clip-skeletons" aria-hidden="true">
            {Array.from({ length: Math.min(clipCount, 5) }).map((_, item) => (
              <div className="clip-ghost" key={item}>
                <span />
                <i />
                <i />
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p className="status error" role="alert">
          {error}
        </p>
      )}

      {source && source !== "ai" && !loading && !error && (
        <p className="clip-source-note">
          {source === "mixed"
            ? t("highlights.sourceMixed")
            : t("highlights.sourceHeuristic")}
        </p>
      )}

      {unread && !loading && !error && (
        <p className="clip-source-note" role="status">
          {t("highlights.unread", unread)}
        </p>
      )}

      {moreInfo && !loading && !error && (
        <p className="muted tiny">{moreInfo}</p>
      )}

      {loaded && clips.length === 0 && !error && (
        <div className="studio-empty highlight-empty">
          <span className="studio-empty-icon">
            <Icon name="sparkles" size={22} />
          </span>
          <strong>{t("highlights.empty")}</strong>
          {onGoImport && (
            <button type="button" className="btn btn-glass" onClick={onGoImport}>
              <Icon name="upload" size={15} />
              {t("studio.overview.openImport")}
            </button>
          )}
        </div>
      )}

      {clips.length > 0 && !loading && (
        <ul className="clip-grid">
          {orderedEntries.map(({ clip, index }, position) => {
            const tStart = clip.start;
            const tEnd = clip.end;
            const clipKey = `${tStart}-${tEnd}`;
            const usedLayout = clipLayouts?.[clipKey];
            const spokenText = segments
              .filter(
                (segment) => segment.end > tStart && segment.start < tEnd
              )
              .map((segment) => segment.text)
              .join(" ")
              .replace(/\s+/g, " ")
              .trim();
            return (
              <li
                className={`clip-tile-card ${
                  selectedClips.has(index) ? "selected" : ""
                }`}
                key={`${clip.start}-${clip.end}-${index}`}
                style={{ "--i": position } as React.CSSProperties}
              >
                <div className="clip-poster">
                  <ClipThumb
                    start={tStart}
                    end={tEnd}
                    poster={poster}
                    mediaUrl={mediaUrl}
                    mediaKind={mediaKind}
                    score={viralityValue(clip.virality)}
                    onPlay={
                      canPreview
                        ? () => onPreview(tStart, tEnd, clip.title)
                        : undefined
                    }
                    playLabel={
                      canPreview
                        ? `${t("highlights.preview")}: ${clip.title}`
                        : t("transcribe.previewNeedsStream")
                    }
                  />
                  {onExportMulti && (
                    <label
                      className="clip-select"
                      title={t("highlights.selectClip", { n: position + 1 })}
                    >
                      <input
                        type="checkbox"
                        checked={selectedClips.has(index)}
                        onChange={() => toggleSelect(index)}
                        aria-label={t("highlights.selectClip", {
                          n: position + 1,
                        })}
                      />
                    </label>
                  )}
                </div>

                <div className="clip-tile-copy">
                  <strong title={clip.title}>{clip.title}</strong>
                  {(clip.hook || spokenText) && (
                    <p title={spokenText}>{clip.hook || spokenText}</p>
                  )}
                </div>

                {clip.subScores && (
                  <dl
                    className="clip-scores"
                    title={t("highlights.viralityHint")}
                  >
                    {(["hook", "flow", "value", "emotion"] as const).map(
                      (key) => {
                        const value = clip.subScores?.[key];
                        if (value === undefined) return null;
                        return (
                          <div key={key}>
                            <dt>{t(`highlights.subScore.${key}`)}</dt>
                            <dd>{value}</dd>
                            <i style={{ width: `${value}%` }} />
                          </div>
                        );
                      }
                    )}
                  </dl>
                )}

                <div className="clip-tile-actions">
                  {onExport && (
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() =>
                        onExport({ ...clip, start: tStart, end: tEnd })
                      }
                    >
                      <Icon name="download" size={14} />
                      {t("export.clipButton")}
                    </button>
                  )}
                  {watchUrl && (
                    <a
                      className="btn ghost"
                      href={watchUrl(tStart)}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      <Icon name="youtube" size={14} />
                      {formatTime(tStart)}
                    </a>
                  )}
                  <details className="clip-copy-menu">
                    <summary
                      className="btn ghost"
                      aria-label={t("highlights.copy")}
                      title={t("highlights.copy")}
                    >
                      <Icon name="captions" size={15} />
                    </summary>
                    <div className="clip-copy-items">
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
                      {clip.hook && (
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => copyText(clip.hook, `${index}:hook`)}
                        >
                          <Icon name="captions" size={13} />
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
                        <Icon name="captions" size={13} />
                        {copiedKey === `${index}:caption`
                          ? t("highlights.copied")
                          : t("highlights.copyCaption")}
                      </button>
                    </div>
                  </details>
                </div>

                <details className="clip-why">
                  <summary>
                    {t("highlights.reason")}
                    <Icon name="chevron-down" size={14} />
                  </summary>
                  <div className="clip-details-body">
                    <span className="mono muted tiny">
                      {formatTime(tStart)} – {formatTime(tEnd)}
                      {usedLayout ? `, ${t(`layout.${usedLayout}`)}` : ""}
                    </span>
                    {clip.origin === "heuristic" && (
                      <span className="origin-pill">
                        {t("highlights.heuristicTag")}
                      </span>
                    )}

                    {clip.reason && (
                      <p className="clip-reason">
                        <span className="clip-reason-label">
                          {t("highlights.reason")}
                        </span>
                        {clip.reason}
                      </p>
                    )}

                    {(clip.moment ||
                      clip.context ||
                      clip.hookReason ||
                      clip.payoff ||
                      clip.standaloneWhy ||
                      clip.engagement?.length ||
                      clip.weaknesses?.length ||
                      clip.confidence !== undefined) && (
                      <div className="clip-assessment">
                        {clip.moment && (
                          <p>
                            <span className="clip-reason-label">
                              {t("highlights.assessment.moment")}
                            </span>
                            {clip.moment}
                          </p>
                        )}
                        {clip.context && (
                          <p>
                            <span className="clip-reason-label">
                              {t("highlights.assessment.context")}
                            </span>
                            {clip.context}
                          </p>
                        )}
                        {clip.hookReason && (
                          <p>
                            <span className="clip-reason-label">
                              {t("highlights.assessment.hook")}
                            </span>
                            {clip.hookReason}
                          </p>
                        )}
                        {clip.payoff && (
                          <p>
                            <span className="clip-reason-label">
                              {t("highlights.assessment.payoff")}
                            </span>
                            {clip.payoff}
                          </p>
                        )}
                        {clip.standaloneWhy && (
                          <p>
                            <span className="clip-reason-label">
                              {t("highlights.assessment.standalone")}
                            </span>
                            {clip.standaloneWhy}
                          </p>
                        )}
                        {clip.engagement && clip.engagement.length > 0 && (
                          <div className="keyword-chips">
                            {clip.engagement.map((signal) => (
                              <span key={signal} className="keyword-chip">
                                {signal}
                              </span>
                            ))}
                          </div>
                        )}
                        {clip.weaknesses && clip.weaknesses.length > 0 && (
                          <div className="keyword-chips clip-weaknesses">
                            <span className="clip-reason-label">
                              {t("highlights.assessment.weaknesses")}
                            </span>
                            {clip.weaknesses.map((risk) => (
                              <span key={risk} className="keyword-chip">
                                {risk}
                              </span>
                            ))}
                          </div>
                        )}
                        {clip.confidence !== undefined && (
                          <span className="muted tiny">
                            {t("highlights.assessment.confidence", {
                              value: Math.round(clip.confidence),
                            })}
                          </span>
                        )}
                      </div>
                    )}

                    {clip.visual && (
                      <p className="clip-visual">
                        <span className="clip-reason-label">
                          {t("highlights.brollIdea")}
                        </span>
                        {clip.visual}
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
                          <span key={kw} className="keyword-chip">
                            {kw}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="clip-suggestions">
                      <div className="suggestion-head">
                        <span className="eyebrow">
                          {t("highlights.suggestionTitle")}
                        </span>
                        <span className="muted tiny">
                          {t("highlights.suggestionHint")}
                        </span>
                      </div>
                      <p className="suggestion-caption">{buildCaption(clip)}</p>
                      <div className="keyword-chips suggestion-tags">
                        {hashtagsFor(clip).map((tag) => (
                          <span key={tag} className="hashtag-chip">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
