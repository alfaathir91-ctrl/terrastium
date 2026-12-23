import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import {
  buildCues,
  buildWordCues,
  canExportVideo,
  exportMultiClip,
  QUALITY_SIZES,
  type CaptionStyle,
  type EmojiMode,
  type ExportQuality,
  type MultiClipSegment,
  type TransitionType,
} from "../lib/exportVideo";
import type { ExportFormatInfo } from "../lib/mp4Sink";
import StylePicker from "./StylePicker";
import Icon from "./Icon";
import TimeLeft from "./TimeLeft";
import {
  exportSeconds,
  loadRates,
  minuteRange,
  recordStage,
  roundedLeft,
} from "../lib/timeEstimate";
import type { HighlightClip } from "./Highlights";
import {
  LAYOUT_KINDS,
  type LayoutKind,
  type LayoutMode,
} from "../lib/layoutEngine";

type Segment = {
  start: number;
  end: number;
  text: string;
  words?: Array<{ word: string; start: number; end: number }>;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return m > 0 ? `${m}:${pad(s)}` : `${pad(s)}`;
}

function viralityBand(score: number) {
  const value = Math.max(1, Math.min(100, Math.round(score)));
  if (value >= 90) return "top";
  if (value >= 70) return "high";
  if (value >= 40) return "mid";
  return "low";
}

type Props = {
  clips: HighlightClip[];
  sourceUrl: string;
  /** Original file, when available; reserved for the offline multi-clip path. */
  sourceBlob?: Blob;
  audioUrl?: string;
  kind: "audio" | "video";
  segments: Segment[];
  aspectRatio?: "9:16" | "1:1" | "16:9";
  initialStyle?: CaptionStyle;
  onClose: () => void;
};

export default function ExportMultiModal({
  clips,
  sourceUrl,
  sourceBlob,
  audioUrl,
  kind,
  segments,
  aspectRatio = "9:16",
  initialStyle = "clean",
  onClose,
}: Props) {
  const { t } = useLanguage();
  const [style, setStyle] = React.useState<CaptionStyle>(initialStyle);
  const styleRef = React.useRef<CaptionStyle>(initialStyle);
  const [tracking, setTracking] = React.useState(true);
  const [layoutMode, setLayoutMode] = React.useState<LayoutMode>("auto");
  const [detectedLayout, setDetectedLayout] = React.useState<LayoutKind | null>(
    null
  );
  const [formatInfo, setFormatInfo] = React.useState<ExportFormatInfo | null>(
    null
  );
  const [quality, setQuality] = React.useState<ExportQuality>("720p");
  const dims = QUALITY_SIZES[quality][aspectRatio] ?? QUALITY_SIZES[quality]["9:16"];
  const [offsetX, setOffsetX] = React.useState(0);
  const [transition, setTransition] = React.useState<TransitionType>("fade");
  const [emojiMode, setEmojiMode] = React.useState<"" | EmojiMode>("");
  const [running, setRunning] = React.useState(false);
  const [pct, setPct] = React.useState(0);
  const [error, setError] = React.useState("");
  const [blobUrl, setBlobUrl] = React.useState("");
  const [done, setDone] = React.useState(false);
  const canvasHost = React.useRef<HTMLDivElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const supported = React.useMemo(() => canExportVideo(), []);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (running) return;
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, running]);

  React.useEffect(() => {
    if (!running) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [running]);

  React.useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  function chooseStyle(item: CaptionStyle) {
    styleRef.current = item;
    setStyle(item);
  }

  const clipSeconds = clips.reduce((sum, item) => sum + (item.end - item.start), 0);
  const workSeconds = React.useMemo(
    () => exportSeconds(clipSeconds, loadRates()),
    // A finished export improves the next estimate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clipSeconds, running]
  );
  const workLabel = (() => {
    if (workSeconds > 90) return t("eta.export", minuteRange(workSeconds));
    return t("eta.exportSeconds", { n: roundedLeft(workSeconds).value });
  })();

  async function start() {
    if (running) return;
    if (!supported) {
      setError(t("export.unsupported"));
      return;
    }
    if (clips.length === 0) {
      setError(t("export.error"));
      return;
    }

    const startedAt = performance.now();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setDone(false);
    setPct(0);
    setError("");
    setDetectedLayout(null);
    setFormatInfo(null);

    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      setBlobUrl("");
    }

    const multiClips: MultiClipSegment[] = clips.map((c) => ({
      start: c.start,
      end: c.end,
      title: c.headline || c.title,
      cues: buildCues(segments, c.start, c.end),
      wordCues: buildWordCues(segments, c.start, c.end),
      style: styleRef.current,
      captionOptions: emojiMode ? { emojiMode: emojiMode as EmojiMode } : undefined,
      keywords: c.keywords,
    }));

    try {
      const { blob } = await exportMultiClip({
        sourceUrl,
        sourceBlob,
        audioUrl,
        kind,
        clips: multiClips,
        transition,
        transitionSeconds: 0.5,
        autoEdit: true,
        aspectRatio,
        offsetX: kind === "video" ? offsetX : 0,
        detectFaces: kind === "video" && tracking,
        layout: kind === "video" ? layoutMode : undefined,
        onLayout: (item) => setDetectedLayout(item),
        onFormat: (info) => setFormatInfo(info),
        width: dims.width,
        height: dims.height,
        onProgress: (value) => setPct(value),
        onCanvas: (canvas) => {
          const host = canvasHost.current;
          if (!host) return;
          host.replaceChildren();
          canvas.style.display = "block";
          canvas.style.maxWidth = "100%";
          canvas.style.maxHeight = "min(44vh, 430px)";
          canvas.style.height = "auto";
          canvas.style.borderRadius = "12px";
          host.appendChild(canvas);
        },
        signal: controller.signal,
      });

      const url = URL.createObjectURL(blob);
      setBlobUrl(url);
      setDone(true);
      recordStage(
        "export",
        (performance.now() - startedAt) / 1000,
        clipSeconds
      );
    } catch (err) {
      const message = String((err as Error)?.message || err);
      if (!message.includes("ABORTED")) {
        setError(t("export.error"));
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }

  function close() {
    abortRef.current?.abort();
    onClose();
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !running) close();
      }}
    >
      <div
        className="modal glass export-modal export-multi-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-multi-title"
      >
        <header className="modal-head">
          <div className="modal-head-copy">
            <h3 id="export-multi-title">{t("export.multiTitle")}</h3>
            <span className="modal-sub mono">
              <Icon name="layers" size={12} />
              {t("export.clipCount", { n: clips.length })}
            </span>
          </div>
          <button
            type="button"
            className="icon-btn modal-close"
            onClick={close}
            disabled={running}
            aria-label={t("export.close")}
            title={t("export.close")}
          >
            <Icon name="close" size={16} />
          </button>
        </header>

        <p className="muted">{t("export.multiSubtitle")}</p>

        {clips.length > 0 && (
          <section className="export-section export-clip-list-block">
            <div className="export-section-head">
              <span className="export-section-label">{t("export.included")}</span>
            </div>
            <ol className="export-clip-list">
              {clips.map((clip, index) => (
                <li key={`${clip.start}-${clip.end}-${index}`}>
                  <span className="export-clip-rank mono">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="export-clip-copy">
                    <strong>{clip.title}</strong>
                    <span className="mono muted tiny">
                      {formatTime(clip.start)}–{formatTime(clip.end)} ·{" "}
                      {Math.max(1, Math.round(clip.end - clip.start))}s
                    </span>
                  </span>
                  <span
                    className={`virality-badge band-${viralityBand(clip.virality)}`}
                    title={t("highlights.viralityHint")}
                  >
                    <Icon name="sparkles" size={12} />
                    {Math.max(1, Math.min(100, Math.round(clip.virality)))}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section className="export-section export-style-section">
          <div className="export-section-head">
            <span className="export-section-label" id="export-multi-style-label">
              {t("export.style")}
            </span>
            <span className="export-section-value mono">{t(`export.${style}`)}</span>
          </div>
          <StylePicker
            value={style}
            onChange={chooseStyle}
            disabled={running}
            labelId="export-multi-style-label"
          />
        </section>

        <section className="export-section export-output">
          <div className="export-section-head">
            <span className="export-section-label">{t("export.output")}</span>
            <span className="muted tiny">
              {t("export.qualityHint", { w: dims.width, h: dims.height })}
            </span>
          </div>
          <div className="export-fields">
            <label className="export-field">
              <span className="export-field-label">{t("export.transition")}</span>
              <select
                className="trim-input export-select"
                value={transition}
                onChange={(event) =>
                  setTransition(event.target.value as TransitionType)
                }
                disabled={running}
              >
                <option value="none">{t("export.transitionNone")}</option>
                <option value="fade">{t("export.transitionFade")}</option>
                <option value="slide">{t("export.transitionSlide")}</option>
                <option value="wipe">{t("export.transitionWipe")}</option>
              </select>
            </label>
            <label className="export-field">
              <span className="export-field-label" id="export-multi-quality-label">
                {t("export.quality")}
              </span>
              <select
                className="trim-input export-select"
                value={quality}
                onChange={(event) =>
                  setQuality(event.target.value as ExportQuality)
                }
                disabled={running}
                aria-labelledby="export-multi-quality-label"
              >
                <option value="720p">{t("export.quality720")}</option>
                <option value="1080p">{t("export.quality1080")}</option>
              </select>
            </label>
            {kind === "video" && (
              <label className="export-field">
                <span className="export-field-label" id="export-multi-layout-label">
                  {t("layout.title")}
                </span>
                <select
                  className="trim-input export-select"
                  value={layoutMode}
                  onChange={(event) => {
                    setLayoutMode(event.target.value as LayoutMode);
                    setDetectedLayout(null);
                  }}
                  disabled={running}
                  aria-labelledby="export-multi-layout-label"
                >
                  <option value="auto">{t("layout.auto")}</option>
                  {LAYOUT_KINDS.map((item) => (
                    <option key={item} value={item}>
                      {t(`layout.${item}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {kind === "video" && (
            <p className="muted tiny export-field-hint">
              {layoutMode === "auto"
                ? t("layout.autoHint")
                : t(`layout.hint.${layoutMode}`)}
            </p>
          )}
        </section>

        <details className="export-advanced">
          <summary>
            <span className="export-advanced-title">
              <Icon name="settings" size={14} />
              {t("export.advanced")}
            </span>
            <span className="muted tiny export-advanced-hint">
              {t("export.advancedHint")}
            </span>
            <Icon
              name="chevron-down"
              size={15}
              className="export-advanced-chevron"
            />
          </summary>

          <div className="export-fields">
            <label className="export-field">
              <span className="export-field-label">{t("export.emoji")}</span>
              <select
                className="trim-input export-select"
                value={emojiMode}
                onChange={(event) =>
                  setEmojiMode(event.target.value as "" | EmojiMode)
                }
                disabled={running}
              >
                <option value="">{t("export.emojiDefault")}</option>
                <option value="none">{t("export.emojiNone")}</option>
                <option value="auto">{t("export.emojiAuto")}</option>
                <option value="start">{t("export.emojiStart")}</option>
                <option value="end">{t("export.emojiEnd")}</option>
                <option value="both">{t("export.emojiBoth")}</option>
              </select>
            </label>
          </div>

          {kind === "video" && (
            <div className="style-row export-field-row">
              <span className="export-field-label">{t("export.reframe")}</span>
              <div className="reframe-group" role="group" aria-label={t("export.reframe")}>
                {(
                  [
                    [-0.55, "export.reframeLeft", "left"],
                    [0, "export.reframeCenter", "center"],
                    [0.55, "export.reframeRight", "right"],
                  ] as const
                ).map(([value, key, id]) => (
                  <button
                    key={id}
                    type="button"
                    className={`btn ghost reframe-btn ${offsetX === value ? "is-active" : ""}`}
                    aria-pressed={offsetX === value}
                    onClick={() => setOffsetX(value)}
                    disabled={running}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {kind === "video" && (
            <div className="export-toggles">
              <label className="export-toggle">
                <input
                  type="checkbox"
                  checked={tracking}
                  onChange={(event) => setTracking(event.target.checked)}
                  disabled={running}
                />
                <span className="export-toggle-copy">
                  <strong>{t("export.tracking")}</strong>
                  <span className="muted tiny">{t("export.trackingHint")}</span>
                </span>
              </label>
            </div>
          )}
        </details>

        <section className="export-preview-block" aria-label={t("export.preview")}>
          <div className="export-section-head">
            <span className="export-section-label">{t("export.preview")}</span>
            <span
              className="export-state"
              role="status"
              data-state={
                running ? "running" : done ? "done" : error ? "error" : "idle"
              }
            >
              {running
                ? t("export.exporting")
                : done
                  ? t("export.complete")
                  : error
                    ? t("export.failed")
                    : t("export.ready")}
            </span>
          </div>

          <div className="preview-box">
            {!running && !done && (
              <span className="muted">{t("export.previewHint")}</span>
            )}
            {detectedLayout && (running || done) && (
              <span className="layout-badge">
                {t("layout.live")}: {t(`layout.${detectedLayout}`)}
              </span>
            )}
            {done && blobUrl ? (
              <video
                className="export-preview"
                src={blobUrl}
                controls
                playsInline
              />
            ) : (
              <div className="canvas-host" ref={canvasHost} />
            )}
          </div>
        </section>

        <dl className="export-facts">
          <div>
            <dt>{t("export.quality")}</dt>
            <dd>
              {dims.width}×{dims.height}
              {formatInfo
                ? ` · ${(formatInfo.videoBitrate / 1_000_000).toFixed(1)} Mbps`
                : ""}
            </dd>
          </div>
          {kind === "video" && (
            <div>
              <dt>{t("layout.title")}</dt>
              <dd>
                {detectedLayout
                  ? t(`layout.${detectedLayout}`)
                  : layoutMode === "auto"
                    ? t("layout.auto")
                    : t(`layout.${layoutMode}`)}
              </dd>
            </div>
          )}
          {formatInfo && (
            <div>
              <dt>{t("export.format")}</dt>
              <dd>
                {formatInfo.container.toUpperCase()} · {formatInfo.video}
                {formatInfo.audio ? ` + ${formatInfo.audio}` : ""}
              </dd>
            </div>
          )}
        </dl>

        {!supported && (
          <p className="muted tiny export-field-hint">{t("export.unsupported")}</p>
        )}

        {running && (
          <div className="extract export-progress" role="status" aria-live="polite">
            <div className="quota-row">
              <span>{t("export.exporting")}</span>
              <span className="mono">{Math.round(pct)}%</span>
            </div>
            <div
              className="quota-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(pct)}
            >
              <div style={{ width: `${Math.max(2, pct)}%` }} />
            </div>
            <TimeLeft seconds={workSeconds} pct={pct} />
            <span className="muted tiny">{t("export.note")}</span>
          </div>
        )}
        {!running && !done && supported && (
          <p className="job-estimate">
            <Icon name="clock" size={14} />
            {workLabel}
          </p>
        )}

        {error && (
          <p className="status error" role="alert">
            <Icon name="close" size={14} />
            {error}
          </p>
        )}
        {done && (
          <p className="status success" role="status">
            <Icon name="check" size={14} />
            {t("export.multiDone")}
          </p>
        )}

        <div className="tool-actions modal-actions export-actions">
          <button
            type="button"
            className="btn primary"
            onClick={start}
            disabled={running || !supported || clips.length === 0}
          >
            {running ? (
              <>
                <span className="spinner" />
                {t("export.exporting")}
              </>
            ) : (
              <>
                <Icon name="wand" size={15} />
                {t("export.exportN", { n: clips.length })}
              </>
            )}
          </button>
          {blobUrl && (
            <a
              className="btn ghost"
              href={blobUrl}
              download={`terrastium-multi.${formatInfo?.container ?? "webm"}`}
            >
              <Icon name="download" size={15} />
              {t("export.downloadMulti")}
            </a>
          )}
          <button
            type="button"
            className="btn ghost"
            onClick={close}
            disabled={running}
          >
            {t("export.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
