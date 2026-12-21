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

type Props = {
  clips: HighlightClip[];
  sourceUrl: string;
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
      title: c.title,
      cues: buildCues(segments, c.start, c.end),
      wordCues: buildWordCues(segments, c.start, c.end),
      style: styleRef.current,
      captionOptions: emojiMode ? { emojiMode: emojiMode as EmojiMode } : undefined,
      keywords: c.keywords,
    }));

    try {
      const { blob } = await exportMultiClip({
        sourceUrl,
        audioUrl,
        kind,
        clips: multiClips,
        transition,
        transitionSeconds: 0.5,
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
      <div className="modal glass" role="dialog" aria-modal="true">
        <header className="modal-head">
          <div>
            <h3>{t("export.multiTitle")}</h3>
            <span className="muted mono">
              {t("export.clipCount", { n: clips.length })}
            </span>
          </div>
          <button
            type="button"
            className="btn ghost"
            onClick={close}
            disabled={running}
          >
            {t("export.close")}
          </button>
        </header>

        <p className="muted">{t("export.multiSubtitle")}</p>

        <div className="style-row">
          <span className="muted tiny" id="export-multi-style-label">
            {t("export.style")}
          </span>
          <StylePicker
            value={style}
            onChange={chooseStyle}
            disabled={running}
            labelId="export-multi-style-label"
          />
        </div>

        <div className="style-row export-field-row">
          <label className="export-field">
            <span className="muted tiny">{t("export.transition")}</span>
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
            <span className="muted tiny">{t("export.quality")}</span>
            <select
              className="trim-input export-select"
              value={quality}
              onChange={(event) =>
                setQuality(event.target.value as ExportQuality)
              }
              disabled={running}
            >
              <option value="720p">{t("export.quality720")}</option>
              <option value="1080p">{t("export.quality1080")}</option>
            </select>
          </label>
          <span className="muted tiny export-hint">
            {t("export.qualityHint", { w: dims.width, h: dims.height })}
          </span>
        </div>

        {kind === "video" && (
          <div className="style-row export-field-row">
            <label className="export-field">
              <span className="muted tiny" id="export-multi-layout-label">
                {t("layout.title")}
              </span>
              <select
                className="trim-input export-select"
                value={layoutMode}
                onChange={(event) =>
                  setLayoutMode(event.target.value as LayoutMode)
                }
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
            <span className="muted tiny export-hint">
              {layoutMode === "auto"
                ? t("layout.autoHint")
                : t(`layout.hint.${layoutMode}`)}
            </span>
          </div>
        )}

        <details className="export-advanced">
          <summary>
            <span>{t("export.advanced")}</span>
            <span className="muted tiny">{t("export.advancedHint")}</span>
          </summary>

          <div className="style-row export-field-row">
            <label className="export-field">
              <span className="muted tiny">{t("export.emoji")}</span>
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
              <span className="muted tiny">{t("export.reframe")}</span>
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
            <div className="style-row">
              <label className="rights-check">
                <input
                  type="checkbox"
                  checked={tracking}
                  onChange={(event) => setTracking(event.target.checked)}
                  disabled={running}
                />
                <span>{t("export.tracking")}</span>
              </label>
              <span className="muted tiny">{t("export.trackingHint")}</span>
            </div>
          )}
        </details>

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

        {formatInfo && (
          <p className="muted tiny export-format">
            {t("export.format")}:{" "}
            <strong>{formatInfo.container.toUpperCase()}</strong> ·{" "}
            {formatInfo.video}
            {formatInfo.audio ? ` + ${formatInfo.audio}` : ""} ·{" "}
            {formatInfo.width}×{formatInfo.height} ·{" "}
            {(formatInfo.videoBitrate / 1_000_000).toFixed(1)} Mbps
          </p>
        )}

        {running && (
          <div className="extract">
            <div className="quota-row">
              <span>{t("export.exporting")}</span>
              <span className="mono">{Math.round(pct)}%</span>
            </div>
            <div className="quota-bar">
              <div style={{ width: `${Math.max(2, pct)}%` }} />
            </div>
            <span className="muted tiny">{t("export.note")}</span>
          </div>
        )}

        {error && <p className="status error">{error}</p>}
        {done && <p className="status">{t("export.multiDone")}</p>}

        <div className="tool-actions modal-actions">
          <button
            type="button"
            className="btn primary"
            onClick={start}
            disabled={running || !supported || clips.length === 0}
          >
            {running
              ? t("export.exporting")
              : t("export.exportN", { n: clips.length })}
          </button>
          {blobUrl && (
            <a className="btn ghost" href={blobUrl} download={`terrastium-multi.${formatInfo?.container ?? "webm"}`}>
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
