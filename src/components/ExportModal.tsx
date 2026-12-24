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
import {
  planBrollPlacements,
  type BrollAssetFile,
} from "../lib/broll";
import { findTightenCuts } from "../lib/tightenCuts";
import { buildCaption, clipFileName } from "../lib/postKit";
import StylePicker from "./StylePicker";
import LiveFrame from "./LiveFrame";
import { useSlidingIndicator } from "./fx";
import Icon from "./Icon";
import { useMp4Support } from "../hooks/useMp4Support";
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

type Props = {
  clip: HighlightClip;
  sourceUrl: string;
  /** Original file, when available: enables the offline export path. */
  sourceBlob?: Blob;
  audioUrl?: string;
  kind: "audio" | "video";
  segments: Segment[];
  aspectRatio?: "9:16" | "1:1" | "16:9";
  initialStyle?: CaptionStyle;
  /** Stock clips from the studio library; the AI idea decides placement. */
  brollAssets?: BrollAssetFile[];
  /** Reports the layout actually used, so the clip card can show it. */
  onLayoutDetected?: (layout: LayoutKind) => void;
  onClose: () => void;
};

const TABS = ["style", "cut", "output"] as const;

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
  sourceBlob,
  audioUrl,
  kind,
  segments,
  aspectRatio = "9:16",
  initialStyle = "clean",
  brollAssets,
  onLayoutDetected,
  onClose,
}: Props) {
  const { t } = useLanguage();
  const [style, setStyle] = React.useState<CaptionStyle>(initialStyle);
  const styleRef = React.useRef<CaptionStyle>(initialStyle);
  const [fast, setFast] = React.useState(false);
  const [tracking, setTracking] = React.useState(true);
  const [roughCut, setRoughCut] = React.useState(true);
  const [layoutMode, setLayoutMode] = React.useState<LayoutMode>("auto");
  const [detectedLayout, setDetectedLayout] = React.useState<LayoutKind | null>(
    null
  );
  const [offsetX, setOffsetX] = React.useState(0);
  const [emojiMode, setEmojiMode] = React.useState<"" | EmojiMode>("");
  const [censor, setCensor] = React.useState(false);
  const [brollOn, setBrollOn] = React.useState(true);
  const [headline, setHeadline] = React.useState(
    clip.headline || clip.title || ""
  );
  const [tab, setTab] = React.useState<(typeof TABS)[number]>("style");
  const tabsRef = useSlidingIndicator<HTMLDivElement>("button.active", tab);
  const [autoEdit, setAutoEdit] = React.useState(true);
  const [soundEffects, setSoundEffects] = React.useState(true);
  const [captionCopied, setCaptionCopied] = React.useState(false);
  const postCaption = React.useMemo(() => buildCaption(clip), [clip]);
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
  const mp4Ready = useMp4Support(dims.width, dims.height);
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

  // The preview shows the same edited captions the export will burn in.
  const liveCues = React.useMemo(
    () =>
      baseCues.map((cue, index) => ({
        ...cue,
        text: cueTexts?.[index] ?? cue.text,
      })),
    [baseCues, cueTexts]
  );

  const liveWords = React.useMemo(
    () => buildWordCues(segments, trimStart, trimEnd),
    [segments, trimStart, trimEnd]
  );

  // Stock overlays: the AI's idea and keywords steer which asset matches, the
  // transcript decides where it is allowed to appear.
  const brollPlacements = React.useMemo(() => {
    if (!brollOn || !brollAssets?.length) return [];
    return planBrollPlacements(segments, brollAssets, {
      clipStart: trimStart,
      clipEnd: trimEnd,
      visual: clip.visual,
      keywords: clip.keywords,
    });
  }, [
    brollOn,
    brollAssets,
    segments,
    trimStart,
    trimEnd,
    clip.visual,
    clip.keywords,
  ]);

  // How much dead air and filler the rough cut would remove from this export,
  // so the toggle shows a real number instead of a promise.
  const roughCutSeconds = React.useMemo(() => {
    if (!roughCut || kind !== "video") return 0;
    const words = buildWordCues(segments, trimStart, trimEnd);
    if (!words.length) return 0;
    return findTightenCuts({
      words,
      clipStart: trimStart,
      clipEnd: trimEnd,
    }).reduce((sum, range) => sum + (range.end - range.start), 0);
  }, [roughCut, kind, segments, trimStart, trimEnd]);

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

  const clipSeconds = trimEnd - trimStart;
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

    const startedAt = performance.now();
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
    const customCaptionOptions = {
      ...(emojiMode ? { emojiMode: emojiMode as EmojiMode } : {}),
      profanityMask: censor,
    };
    const wordCues = buildWordCues(segments, trimStart, trimEnd);

    try {
      const { blob } = await exportClip({
        sourceUrl,
        sourceBlob,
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
        tightenCuts: kind === "video" && roughCut,
        autoEdit,
        soundEffects,
        broll: brollPlacements.flatMap((placement) => {
          const asset = brollAssets?.find(
            (item) => item.id === placement.assetId
          );
          return asset
            ? [
                {
                  start: placement.start,
                  end: placement.end,
                  blob: asset.blob,
                  offset: placement.offset,
                },
              ]
            : [];
        }),
        layout: kind === "video" ? layoutMode : undefined,
        onLayout: (item) => {
          setDetectedLayout(item);
          onLayoutDetected?.(item);
        },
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

  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(postCaption);
      setCaptionCopied(true);
      window.setTimeout(() => setCaptionCopied(false), 1800);
    } catch {
      // The text stays selectable when the clipboard is blocked.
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
        className="modal glass export-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
      >
        <header className="modal-head">
          <div className="modal-head-copy">
            <h3 id="export-modal-title" title={clip.title}>
              {clip.title || t("export.title")}
            </h3>
            <span className="modal-sub mono">
              <Icon name="clock" size={12} />
              {formatTime(trimStart)} – {formatTime(trimEnd)} ·{" "}
              {Math.max(1, Math.round(trimEnd - trimStart))}s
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

        <div className="export-work">
          <div className="export-stage">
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
              !running && (
              <LiveFrame
                sourceUrl={sourceUrl}
                kind={kind}
                start={trimStart}
                end={trimEnd}
                aspect={aspectRatio}
                style={style}
                cues={liveCues}
                words={liveWords}
                keywords={clip.keywords}
                offsetX={offsetX}
                headline={headline}
              />
              )
            )}
            {/* Always mounted: the renderer hands over its canvas at once. */}
            <div className="canvas-host" ref={canvasHost} hidden={!running} />
          </div>
        </section>

            {!running && !done && (
              <p className="muted tiny">{t("export.liveHint")}</p>
            )}
        <dl className="export-facts">
          <div>
            <dt>{t("export.quality")}</dt>
            <dd>
              {fast ? Math.round(dims.width / 4) * 2 : dims.width}×
              {fast ? Math.round(dims.height / 4) * 2 : dims.height}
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

        {formatInfo?.container === "webm" && roughCut && (
          <p className="muted tiny export-field-hint">
            {t("export.roughCutUnavailable")}
          </p>
        )}

        {supported && mp4Ready === false && !formatInfo && (
          <p className="muted tiny export-field-hint">{t("export.noMp4")}</p>
        )}
        {!supported && (
          <p className="muted tiny export-field-hint">{t("export.unsupported")}</p>
        )}

        {done && (
          <section className="export-section export-post">
            <div className="export-section-head">
              <span className="export-section-label">{t("export.postText")}</span>
              <button type="button" className="btn ghost" onClick={copyCaption}>
                <Icon name="captions" size={13} />
                {captionCopied ? t("highlights.copied") : t("highlights.copyPost")}
              </button>
            </div>
            <p className="export-post-text">{postCaption}</p>
          </section>
        )}

          </div>

          <div className="export-settings">
            <div
              className="export-tabs"
              role="tablist"
              aria-label={t("export.title")}
              ref={tabsRef}
            >
              {TABS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`export-tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls="export-panel"
                  className={tab === id ? "active" : ""}
                  onClick={() => setTab(id)}
                >
                  {t(`export.tab.${id}`)}
                </button>
              ))}
            </div>
            <div
              className="export-panel"
              id="export-panel"
              role="tabpanel"
              aria-labelledby={`export-tab-${tab}`}
            >
              {tab === "style" && (
                <>
        <section className="export-section export-style-section">
          <div className="export-section-head">
            <span className="export-section-label" id="export-style-label">
              {t("export.style")}
            </span>
            <span className="export-section-value mono">{t(`export.${style}`)}</span>
          </div>
          <StylePicker
            value={style}
            onChange={chooseStyle}
            disabled={running}
            labelId="export-style-label"
          />
        </section>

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
                </>
              )}
              {tab === "cut" && (
                <>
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

            <label className="export-field">
              <span className="export-field-label">{t("export.headline")}</span>
              <input
                className="trim-input"
                value={headline}
                maxLength={90}
                onChange={(event) => setHeadline(event.target.value)}
                disabled={running}
                placeholder={t("export.headlinePlaceholder")}
              />
            </label>

                  {baseCues.length > 0 && (
                    <section className="export-section">
                      <div className="export-section-head">
                        <span className="export-section-label">
                          {t("export.captionsEdit")}
                        </span>
                        <span className="muted tiny">
                          {t("export.captionsHint")}
                        </span>
                      </div>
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
                    </section>
                  )}
                </>
              )}
              {tab === "output" && (
                <>
        <section className="export-section export-output">
          <div className="export-section-head">
            <span className="export-section-label">{t("export.output")}</span>
            <span className="muted tiny">
              {t("export.qualityHint", {
                w: fast ? Math.round(dims.width / 4) * 2 : dims.width,
                h: fast ? Math.round(dims.height / 4) * 2 : dims.height,
              })}
            </span>
          </div>
          <div className="export-fields">
            <label className="export-field">
              <span className="export-field-label" id="export-quality-label">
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
            {kind === "video" && (
              <label className="export-field">
                <span className="export-field-label" id="export-layout-label">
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

          <div className="export-toggles">
            <label className="export-toggle">
              <input
                type="checkbox"
                checked={autoEdit}
                onChange={(event) => setAutoEdit(event.target.checked)}
                disabled={running}
              />
              <span className="export-toggle-copy">
                <strong>{t("export.autoEdit")}</strong>
                <span className="muted tiny">{t("export.autoEditHint")}</span>
              </span>
            </label>

            {kind === "video" && (
              <label className="export-toggle">
                <input
                  type="checkbox"
                  checked={soundEffects}
                  onChange={(event) => setSoundEffects(event.target.checked)}
                  disabled={running}
                />
                <span className="export-toggle-copy">
                  <strong>{t("export.soundEffects")}</strong>
                  <span className="muted tiny">
                    {audioUrl
                      ? t("export.soundEffectsUnavailable")
                      : t("export.soundEffectsHint")}
                  </span>
                </span>
              </label>
            )}

            <label className="export-toggle">
              <input
                type="checkbox"
                checked={fast}
                onChange={(event) => setFast(event.target.checked)}
                disabled={running}
              />
              <span className="export-toggle-copy">
                <strong>{t("export.fast")}</strong>
                <span className="muted tiny">{t("export.fastHint")}</span>
              </span>
            </label>

            {kind === "video" && (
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
            )}

            <label className="export-toggle">
              <input
                type="checkbox"
                checked={roughCut}
                onChange={(event) => setRoughCut(event.target.checked)}
                disabled={running}
              />
              <span className="export-toggle-copy">
                <strong>{t("export.roughCut")}</strong>
                <span className="muted tiny">
                  {roughCutSeconds >= 0.5
                    ? t("export.roughCutSaves", {
                        seconds: roughCutSeconds.toFixed(1),
                      })
                    : t("export.roughCutHint")}
                </span>
              </span>
            </label>

            <label className="export-toggle">
              <input
                type="checkbox"
                checked={censor}
                onChange={(event) => setCensor(event.target.checked)}
                disabled={running}
              />
              <span className="export-toggle-copy">
                <strong>{t("export.censor")}</strong>
              </span>
            </label>

            {brollAssets && brollAssets.length > 0 && (
              <div className="export-broll">
                <label className="export-toggle">
                  <input
                    type="checkbox"
                    checked={brollOn}
                    onChange={(event) => setBrollOn(event.target.checked)}
                    disabled={running}
                  />
                  <span className="export-toggle-copy">
                    <strong>{t("export.broll")}</strong>
                    <span className="muted tiny">
                      {brollPlacements.length
                        ? t("export.brollCount", {
                            count: brollPlacements.length,
                          })
                        : t("export.brollNone")}
                    </span>
                  </span>
                </label>
                {brollOn && (clip.visual || clip.keywords.length > 0) ? (
                  <p className="muted tiny export-broll-idea">
                    {t("export.brollIdea", {
                      idea:
                        clip.visual ||
                        clip.keywords.slice(0, 3).join(", "),
                    })}
                  </p>
                ) : null}
              </div>
            )}
          </div>
                </>
              )}
            </div>
          </div>
        </div>

        <footer className="export-foot">
          <div className="export-foot-status">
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
            {t("export.done")}
          </p>
        )}

          </div>
        <div className="tool-actions modal-actions export-actions">
          {blobUrl && (
            <a
              className="btn primary"
              href={blobUrl}
              download={clipFileName(
                headline.trim() || clip.title,
                formatInfo?.container ?? "webm"
              )}
            >
              <Icon name="download" size={15} />
              {t("export.download")}
            </a>
          )}
          <button
            type="button"
            className={blobUrl ? "btn ghost" : "btn primary"}
            onClick={start}
            disabled={running || !supported}
          >
            {running ? (
              <>
                <span className="spinner" />
                {t("export.exporting")}
              </>
            ) : (
              <>
                <Icon name="wand" size={15} />
                {t(blobUrl ? "export.startAgain" : "export.start")}
              </>
            )}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={close}
            disabled={running}
          >
            {t("export.close")}
          </button>
        </div>
        </footer>
      </div>
    </div>
  );
}
