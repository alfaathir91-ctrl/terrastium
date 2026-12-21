import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import {
  buildCues,
  buildWordCues,
  canExportVideo,
  exportClip,
  QUALITY_SIZES,
  type CaptionStyle,
  type EmojiMode,
  type ExportQuality,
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
  clip: HighlightClip;
  sourceUrl: string;
  audioUrl?: string;
  kind: "audio" | "video";
  segments: Segment[];
  aspectRatio?: "9:16" | "1:1" | "16:9";
  initialStyle?: CaptionStyle;
  /** Reports the layout actually used, so the clip card can show it. */
  onLayoutDetected?: (layout: LayoutKind) => void;
  onClose: () => void;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return m > 0 ? `${m}:${pad(s)}` : `${pad(s)}`;
}

export default function ExportModal({
  clip,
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
  const [fast, setFast] = React.useState(false);
  const [tracking, setTracking] = React.useState(true);
  const [layoutMode, setLayoutMode] = React.useState<LayoutMode>("auto");
  const [detectedLayout, setDetectedLayout] = React.useState<LayoutKind | null>(
    null
  );
  const [offsetX, setOffsetX] = React.useState(0);
  const [emojiMode, setEmojiMode] = React.useState<"" | EmojiMode>("");
  const [headline, setHeadline] = React.useState(clip.title || "");
  const [cueTexts, setCueTexts] = React.useState<string[] | null>(null);
  const [running, setRunning] = React.useState(false);
  const [pct, setPct] = React.useState(0);
  const [error, setError] = React.useState("");
  const [blobUrl, setBlobUrl] = React.useState("");
  const [formatInfo, setFormatInfo] = React.useState<ExportFormatInfo | null>(
    null
  );
  const [quality, setQuality] = React.useState<ExportQuality>("720p");
  const dims = QUALITY_SIZES[quality][aspectRatio] ?? QUALITY_SIZES[quality]["9:16"];
  const [done, setDone] = React.useState(false);
  const canvasHost = React.useRef<HTMLDivElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const supported = React.useMemo(() => canExportVideo(), []);

  // Trim/extend within the transcribed range.
  const trimMax = Math.max(
    1,
    clip.end,
    ...segments.map((segment) => segment.end)
  );
  const [trimStart, setTrimStart] = React.useState(clip.start);
  const [trimEnd, setTrimEnd] = React.useState(clip.end);
  const baseCues = React.useMemo(
    () => buildCues(segments, trimStart, trimEnd),
    [segments, trimStart, trimEnd]
  );
  React.useEffect(() => {
    setCueTexts(null);
  }, [trimStart, trimEnd, segments]);

  function onTrimStart(value: number) {
    setTrimStart(Math.min(Math.max(0, value), trimEnd - 0.5));
  }

  function onTrimEnd(value: number) {
    setTrimEnd(Math.max(Math.min(trimMax, value), trimStart + 0.5));
  }

  function resetTrim() {
    setTrimStart(clip.start);
    setTrimEnd(clip.end);
  }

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

  // Closing the tab stops the render (browsers cannot continue it), so warn
  // instead of silently losing the export.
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

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setDone(false);
    setPct(0);
    setError("");
    setDetectedLayout(null);
    setFormatInfo(null);

    if (canvasHost.current) canvasHost.current.replaceChildren();
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      setBlobUrl("");
    }

    const cues = baseCues.map((cue, index) => {
      const edited = cueTexts?.[index];
      return edited !== undefined ? { ...cue, text: edited } : cue;
    });
    const customCaptionOptions = emojiMode
      ? { emojiMode: emojiMode as EmojiMode }
      : undefined;
    const wordCues = buildWordCues(segments, trimStart, trimEnd);

    try {
      const { blob } = await exportClip({
        sourceUrl,
        audioUrl,
        kind,
        start: trimStart,
        end: trimEnd,
        cues,
        wordCues,
        style: styleRef.current,
        captionOptions: customCaptionOptions,
        title: headline.trim() || undefined,
        keywords: clip.keywords,
        offsetX: kind === "video" ? offsetX : 0,
        detectFaces: kind === "video" && tracking,
        layout: kind === "video" ? layoutMode : undefined,
        onLayout: (item) => setDetectedLayout(item),
        onFormat: (info) => setFormatInfo(info),
        width: fast
          ? Math.round((dims.width ?? 720) / 4) * 2
          : dims.width,
        height: fast
          ? Math.round((dims.height ?? 1280) / 4) * 2
          : dims.height,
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
        setError(
          message.includes("UNSUPPORTED")
            ? t("export.unsupported")
            : t("export.error")
        );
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
            <h3>{t("export.title")}</h3>
            <span className="muted mono">
              {formatTime(trimStart)} – {formatTime(trimEnd)} ·{" "}
              {Math.max(1, Math.round(trimEnd - trimStart))}s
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

        <p className="muted">{t("export.subtitle")}</p>

        <div className="style-row">
          <span className="muted tiny" id="export-style-label">
            {t("export.style")}
          </span>
          <StylePicker
            value={style}
            onChange={chooseStyle}
            disabled={running}
            labelId="export-style-label"
          />
        </div>

        <details className="export-advanced">
          <summary>
            <span>{t("export.advanced")}</span>
            <span className="muted tiny">{t("export.advancedHint")}</span>
          </summary>

          <div className="trim-block">
            <span className="muted tiny" id="export-trim-label">
              {t("export.trimTitle")}
            </span>
            <div className="trim-track" aria-hidden="true">
              <span
                className="trim-selection"
                style={{
                  left: `${(trimStart / trimMax) * 100}%`,
                  width: `${((trimEnd - trimStart) / trimMax) * 100}%`,
                }}
              />
            </div>
            <div className="trim-sliders">
              <label className="trim-slider">
                <span>{t("export.trimStart")}</span>
                <input
                  type="range"
                  min={0}
                  max={trimMax}
                  step={0.1}
                  value={trimStart}
                  disabled={running}
                  onChange={(event) => onTrimStart(Number(event.target.value))}
                  aria-label={t("export.trimStart")}
                />
                <input
                  className="trim-number mono"
                  type="number"
                  min={0}
                  max={trimMax}
                  step={0.1}
                  value={trimStart.toFixed(1)}
                  disabled={running}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    if (Number.isFinite(next)) onTrimStart(next);
                  }}
                  aria-label={t("export.trimStart")}
                />
              </label>
              <label className="trim-slider">
                <span>{t("export.trimEnd")}</span>
                <input
                  type="range"
                  min={0}
                  max={trimMax}
                  step={0.1}
                  value={trimEnd}
                  disabled={running}
                  onChange={(event) => onTrimEnd(Number(event.target.value))}
                  aria-label={t("export.trimEnd")}
                />
                <input
                  className="trim-number mono"
                  type="number"
                  min={0}
                  max={trimMax}
                  step={0.1}
                  value={trimEnd.toFixed(1)}
                  disabled={running}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    if (Number.isFinite(next)) onTrimEnd(next);
                  }}
                  aria-label={t("export.trimEnd")}
                />
              </label>
            </div>
            <div className="trim-foot">
              <span className="muted tiny">
                {t("export.trimDuration", {
                  seconds: (trimEnd - trimStart).toFixed(1),
                  total: trimMax.toFixed(1),
                })}
              </span>
              <button
                type="button"
                className="btn ghost trim-reset"
                onClick={resetTrim}
                disabled={running}
              >
                {t("export.trimReset")}
              </button>
            </div>
          </div>

          <div className="style-row export-field-row">
            <label className="export-field">
              <span className="muted tiny">{t("export.headline")}</span>
              <input
                className="trim-input"
                value={headline}
                maxLength={90}
                onChange={(event) => setHeadline(event.target.value)}
                disabled={running}
                placeholder={t("export.headlinePlaceholder")}
              />
            </label>
          </div>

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

          {baseCues.length > 0 && (
            <details className="caption-edit">
              <summary>
                <span>{t("export.captionsEdit")}</span>
                <span className="muted tiny">{t("export.captionsHint")}</span>
              </summary>
              <div className="caption-edit-list">
                {baseCues.map((cue, index) => (
                  <label className="caption-edit-row" key={`${cue.start}-${index}`}>
                    <span className="mono muted tiny">
                      {formatTime(cue.start)}–{formatTime(cue.end)}
                    </span>
                    <input
                      className="trim-input"
                      value={cueTexts?.[index] ?? cue.text}
                      onChange={(event) => {
                        const value = event.target.value;
                        setCueTexts((prev) => {
                          const next = baseCues.map(
                            (item, j) => prev?.[j] ?? item.text
                          );
                          next[index] = value;
                          return next;
                        });
                      }}
                      disabled={running}
                    />
                  </label>
                ))}
              </div>
            </details>
          )}

          <div className="style-row">
            <label className="rights-check">
              <input
                type="checkbox"
                checked={fast}
                onChange={(event) => setFast(event.target.checked)}
                disabled={running}
              />
              <span>{t("export.fast")}</span>
            </label>
            <span className="muted tiny">{t("export.fastHint")}</span>
          </div>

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

        <div className="style-row export-field-row">
          <label className="export-field">
            <span className="muted tiny" id="export-quality-label">
              {t("export.quality")}
            </span>
            <select
              className="trim-input export-select"
              value={quality}
              onChange={(event) =>
                setQuality(event.target.value as ExportQuality)
              }
              disabled={running}
              aria-labelledby="export-quality-label"
            >
              <option value="720p">{t("export.quality720")}</option>
              <option value="1080p">{t("export.quality1080")}</option>
            </select>
          </label>
          <span className="muted tiny export-hint">
            {t("export.qualityHint", {
              w: fast ? Math.round(dims.width / 4) * 2 : dims.width,
              h: fast ? Math.round(dims.height / 4) * 2 : dims.height,
            })}
          </span>
        </div>

        {kind === "video" && (
          <div className="style-row export-field-row">
            <label className="export-field">
              <span className="muted tiny" id="export-layout-label">
                {t("layout.title")}
              </span>
              <select
                className="trim-input export-select"
                value={layoutMode}
                onChange={(event) =>
                  setLayoutMode(event.target.value as LayoutMode)
                }
                disabled={running}
                aria-labelledby="export-layout-label"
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
        {done && <p className="status">{t("export.done")}</p>}

        <div className="tool-actions modal-actions">
          <button
            type="button"
            className="btn primary"
            onClick={start}
            disabled={running || !supported}
          >
            {running ? t("export.exporting") : t("export.start")}
          </button>
          {blobUrl && (
            <a
              className="btn ghost"
              href={blobUrl}
              download={`terrastium-${formatTime(trimStart).replace(":", "-")}.${formatInfo?.container ?? "webm"}`}
            >
              {t("export.download")}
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
