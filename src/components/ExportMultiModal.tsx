import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import {
  buildCues,
  buildWordCues,
  canExportVideo,
  exportClip,
  exportMultiClip,
  QUALITY_SIZES,
  type CaptionStyle,
  type EmojiMode,
  type ExportQuality,
  type MultiClipSegment,
  type TransitionType,
} from "../lib/exportVideo";
import type { ExportFormatInfo } from "../lib/mp4Sink";
import { planBrollPlacements, type BrollAssetFile } from "../lib/broll";
import { buildCaption } from "../lib/postKit";
import {
  batchFileName,
  batchProgress,
  runExportQueue,
  type ExportJobState,
} from "../lib/batchExport";
import { useMp4Support } from "../hooks/useMp4Support";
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
  /** Original file, when available: enables the offline export path. */
  sourceBlob?: Blob;
  audioUrl?: string;
  kind: "audio" | "video";
  segments: Segment[];
  aspectRatio?: "9:16" | "1:1" | "16:9";
  initialStyle?: CaptionStyle;
  /** Stock clips from the studio library, placed per clip. */
  brollAssets?: BrollAssetFile[];
  /** Reports the layout actually used, so the clip cards can show it. */
  onLayoutDetected?: (clip: HighlightClip, layout: LayoutKind) => void;
  onClose: () => void;
};

/** One file per clip, or everything joined into a single video. */
type OutputMode = "separate" | "merged";

type Job = { state: ExportJobState; url: string; fileName: string };

const waitingJob: Job = { state: "waiting", url: "", fileName: "" };

/** Browsers may ask once before a page saves several files. */
function saveFile(url: string, fileName: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export default function ExportMultiModal({
  clips,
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
  const [mode, setMode] = React.useState<OutputMode>("separate");
  const [titleOn, setTitleOn] = React.useState(true);
  const [autoEdit, setAutoEdit] = React.useState(true);
  const [soundEffects, setSoundEffects] = React.useState(true);
  const [roughCut, setRoughCut] = React.useState(true);
  const [jobs, setJobs] = React.useState<Job[]>(() =>
    clips.map(() => waitingJob)
  );
  const [watching, setWatching] = React.useState<number | null>(null);
  const [copied, setCopied] = React.useState<number | null>(null);
  const [round, setRound] = React.useState<number[]>([]);
  const jobUrlsRef = React.useRef<string[]>([]);
  const separate = mode === "separate";
  const finished = jobs.filter((job) => job.state === "done").length;
  const failed = jobs.filter((job) => job.state === "failed").length;
  // Files already made keep their settings: a retry must match them.
  const locked = running || (separate && finished + failed > 0);
  const mp4Ready = useMp4Support(dims.width, dims.height);
  const canvasHost = React.useRef<HTMLDivElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const supported = React.useMemo(() => canExportVideo(), []);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
      for (const url of jobUrlsRef.current) URL.revokeObjectURL(url);
      jobUrlsRef.current = [];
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

  function showCanvas(canvas: HTMLCanvasElement) {
    const host = canvasHost.current;
    if (!host) return;
    host.replaceChildren();
    canvas.style.display = "block";
    canvas.style.maxWidth = "100%";
    canvas.style.maxHeight = "min(44vh, 430px)";
    canvas.style.height = "auto";
    canvas.style.borderRadius = "12px";
    host.appendChild(canvas);
  }

  async function exportOne(index: number, signal: AbortSignal) {
    const clip = clips[index];
    const startedAt = performance.now();
    let extension = "webm";
    setPct(0);
    setDetectedLayout(null);
    const placements = brollAssets?.length
      ? planBrollPlacements(segments, brollAssets, {
          clipStart: clip.start,
          clipEnd: clip.end,
          visual: clip.visual,
          keywords: clip.keywords,
        })
      : [];
    const { blob } = await exportClip({
      sourceUrl,
      sourceBlob,
      audioUrl,
      kind,
      start: clip.start,
      end: clip.end,
      cues: buildCues(segments, clip.start, clip.end),
      wordCues: buildWordCues(segments, clip.start, clip.end),
      style: styleRef.current,
      captionOptions: emojiMode ? { emojiMode } : undefined,
      title: titleOn ? clip.headline || clip.title || undefined : undefined,
      keywords: clip.keywords,
      offsetX: kind === "video" ? offsetX : 0,
      detectFaces: kind === "video" && tracking,
      tightenCuts: kind === "video" && roughCut,
      autoEdit,
      soundEffects,
      broll: placements.flatMap((placement) => {
        const asset = brollAssets?.find((item) => item.id === placement.assetId);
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
        onLayoutDetected?.(clip, item);
      },
      onFormat: (info) => {
        extension = info.container;
        setFormatInfo(info);
      },
      width: dims.width,
      height: dims.height,
      onProgress: (value) => setPct(value),
      onCanvas: showCanvas,
      signal,
    });
    if (signal.aborted) throw new Error("ABORTED");
    const fileName = batchFileName(index, clip.headline || clip.title, extension);
    const url = URL.createObjectURL(blob);
    jobUrlsRef.current.push(url);
    setJobs((prev) =>
      prev.map((job, i) => (i === index ? { ...job, url, fileName } : job))
    );
    saveFile(url, fileName);
    recordStage(
      "export",
      (performance.now() - startedAt) / 1000,
      clip.end - clip.start
    );
  }

  /** Exports every clip that has no file yet, so a retry repeats only those. */
  async function startSeparate() {
    if (running) return;
    if (!supported) {
      setError(t("export.unsupported"));
      return;
    }
    const pending = jobs.flatMap((job, i) => (job.state === "done" ? [] : [i]));
    if (!pending.length) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRound(pending);
    setRunning(true);
    setWatching(null);
    setError("");
    setPct(0);
    setJobs((prev) =>
      prev.map((job) => (job.state === "failed" ? waitingJob : job))
    );
    await runExportQueue(
      pending,
      (index) => exportOne(index, controller.signal),
      (index, state, problem) => {
        if (problem) console.error("Clip export failed", problem);
        setJobs((prev) =>
          prev.map((job, i) => (i === index ? { ...job, state } : job))
        );
      },
      controller.signal
    );
    canvasHost.current?.replaceChildren();
    abortRef.current = null;
    setRunning(false);
  }

  /** Drops the finished files so the settings can change. */
  function startOver() {
    for (const url of jobUrlsRef.current) URL.revokeObjectURL(url);
    jobUrlsRef.current = [];
    setJobs(clips.map(() => waitingJob));
    setWatching(null);
    setFormatInfo(null);
    setDetectedLayout(null);
    setError("");
  }

  async function copyCaption(index: number) {
    try {
      await navigator.clipboard.writeText(buildCaption(clips[index]));
      setCopied(index);
      window.setTimeout(
        () => setCopied((current) => (current === index ? null : current)),
        1800
      );
    } catch {
      setError(t("export.copyFailed"));
    }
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
        onCanvas: showCanvas,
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

  // Time left covers this round only: a retry is shorter than the first run.
  const roundSeconds = round.map((i) => clips[i].end - clips[i].start);
  const shownPct = separate
    ? batchProgress(
        roundSeconds,
        round.map((i) => jobs[i].state),
        pct
      )
    : pct;
  const shownSeconds = separate
    ? exportSeconds(
        roundSeconds.reduce((sum, value) => sum + value, 0),
        loadRates()
      )
    : workSeconds;
  const allDone = separate ? finished === clips.length && !running : done;
  const watchedUrl = watching !== null ? jobs[watching]?.url : "";
  const videoUrl = separate ? watchedUrl : done ? blobUrl : "";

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

        <div className="export-work">
          <div className="export-stage">
            <p className="muted tiny">
              {t(separate ? "export.separateSubtitle" : "export.multiSubtitle")}
            </p>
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
                  {separate && (running || finished + failed > 0) ? (
                    <span className="export-job" data-state={jobs[index].state}>
                      {jobs[index].state === "done" ? (
                        <>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => setWatching(index)}
                            disabled={running}
                            aria-label={t("export.jobPlay", { n: index + 1 })}
                            title={t("export.jobPlay", { n: index + 1 })}
                          >
                            <Icon name="play" size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => void copyCaption(index)}
                            aria-label={t("highlights.copyCaption")}
                            title={
                              copied === index
                                ? t("highlights.copied")
                                : t("highlights.copyCaption")
                            }
                          >
                            <Icon
                              name={copied === index ? "check" : "captions"}
                              size={13}
                            />
                          </button>
                          <a
                            className="icon-btn"
                            href={jobs[index].url}
                            download={jobs[index].fileName}
                            aria-label={t("export.jobDownload", { n: index + 1 })}
                            title={t("export.jobDownload", { n: index + 1 })}
                          >
                            <Icon name="download" size={13} />
                          </a>
                        </>
                      ) : jobs[index].state === "running" ? (
                        <span className="mono">{Math.round(pct)}%</span>
                      ) : (
                        <span className="tiny">
                          {t(
                            jobs[index].state === "failed"
                              ? "export.failed"
                              : "export.jobWaiting"
                          )}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span
                      className={`virality-badge band-${viralityBand(clip.virality)}`}
                      title={t("highlights.viralityHint")}
                    >
                      <Icon name="sparkles" size={12} />
                      {Math.max(1, Math.min(100, Math.round(clip.virality)))}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}

        <section className="export-preview-block"
          hidden={!running && finished === 0 && !done} aria-label={t("export.preview")}>
          <div className="export-section-head">
            <span className="export-section-label">{t("export.preview")}</span>
            <span
              className="export-state"
              role="status"
              data-state={
                running
                  ? "running"
                  : allDone
                    ? "done"
                    : error || failed > 0
                      ? "error"
                      : "idle"
              }
            >
              {running
                ? t("export.exporting")
                : allDone
                  ? t("export.complete")
                  : error || failed > 0
                    ? t("export.failed")
                    : t("export.ready")}
            </span>
          </div>

          <div className="preview-box">
            {!running && !videoUrl && (
              <span className="muted">
                {t(
                  separate && finished > 0
                    ? "export.jobPreviewHint"
                    : "export.previewHint"
                )}
              </span>
            )}
            {detectedLayout && (running || done) && (
              <span className="layout-badge">
                {t("layout.live")}: {t(`layout.${detectedLayout}`)}
              </span>
            )}
            {videoUrl ? (
              <video
                className="export-preview"
                src={videoUrl}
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

        {supported && mp4Ready === false && !formatInfo && (
          <p className="muted tiny export-field-hint">{t("export.noMp4")}</p>
        )}
        {!supported && (
          <p className="muted tiny export-field-hint">{t("export.unsupported")}</p>
        )}

          </div>
          <div className="export-settings">
            <div className="export-panel">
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
            disabled={locked}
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
              <span className="export-field-label">{t("export.mode")}</span>
              <select
                className="trim-input export-select"
                value={mode}
                onChange={(event) => setMode(event.target.value as OutputMode)}
                disabled={locked}
              >
                <option value="separate">{t("export.modeSeparate")}</option>
                <option value="merged">{t("export.modeMerged")}</option>
              </select>
            </label>
            {!separate && (
            <label className="export-field">
              <span className="export-field-label">{t("export.transition")}</span>
              <select
                className="trim-input export-select"
                value={transition}
                onChange={(event) =>
                  setTransition(event.target.value as TransitionType)
                }
                disabled={locked}
              >
                <option value="none">{t("export.transitionNone")}</option>
                <option value="fade">{t("export.transitionFade")}</option>
                <option value="slide">{t("export.transitionSlide")}</option>
                <option value="wipe">{t("export.transitionWipe")}</option>
              </select>
            </label>
            )}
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
                disabled={locked}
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
                  disabled={locked}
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
                disabled={locked}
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
                    disabled={locked}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {separate && (
            <div className="export-toggles">
              {(
                [
                  ["headline", titleOn, setTitleOn, "headlinePlaceholder"],
                  ["autoEdit", autoEdit, setAutoEdit, "autoEditHint"],
                  ...(kind === "video"
                    ? [
                        [
                          "soundEffects",
                          soundEffects,
                          setSoundEffects,
                          "soundEffectsHint",
                        ],
                        ["roughCut", roughCut, setRoughCut, "roughCutHint"],
                      ]
                    : []),
                ] as Array<[string, boolean, (value: boolean) => void, string]>
              ).map(([key, value, change, hint]) => (
                <label className="export-toggle" key={key}>
                  <input
                    type="checkbox"
                    checked={value}
                    onChange={(event) => change(event.target.checked)}
                    disabled={locked}
                  />
                  <span className="export-toggle-copy">
                    <strong>{t(`export.${key}`)}</strong>
                    <span className="muted tiny">{t(`export.${hint}`)}</span>
                  </span>
                </label>
              ))}
            </div>
          )}

          {kind === "video" && (
            <div className="export-toggles">
              <label className="export-toggle">
                <input
                  type="checkbox"
                  checked={tracking}
                  onChange={(event) => setTracking(event.target.checked)}
                  disabled={locked}
                />
                <span className="export-toggle-copy">
                  <strong>{t("export.tracking")}</strong>
                  <span className="muted tiny">{t("export.trackingHint")}</span>
                </span>
              </label>
            </div>
          )}
        </details>

            </div>
          </div>
        </div>

        <footer className="export-foot">
          <div className="export-foot-status">
        {running && (
          <div className="extract export-progress" role="status" aria-live="polite">
            <div className="quota-row">
              <span>
                {separate
                  ? t("export.jobProgress", { done: finished, total: clips.length })
                  : t("export.exporting")}
              </span>
              <span className="mono">{Math.round(shownPct)}%</span>
            </div>
            <div
              className="quota-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(shownPct)}
            >
              <div style={{ width: `${Math.max(2, shownPct)}%` }} />
            </div>
            <TimeLeft seconds={shownSeconds} pct={shownPct} />
            <span className="muted tiny">{t("export.note")}</span>
          </div>
        )}
        {!running && !done && finished + failed === 0 && supported && (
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
        {separate && !running && failed > 0 && (
          <p className="status error" role="alert">
            <Icon name="close" size={14} />
            {t("export.jobsFailed", { n: failed })}
          </p>
        )}
        {separate && !running && finished > 0 && (
          <p className="status success" role="status">
            <Icon name="check" size={14} />
            {t("export.jobsDone", { done: finished, total: clips.length })}
          </p>
        )}
        {done && !separate && (
          <p className="status success" role="status">
            <Icon name="check" size={14} />
            {t("export.multiDone")}
          </p>
        )}

          </div>
        <div className="tool-actions modal-actions export-actions">
          <button
            type="button"
            className="btn primary"
            onClick={
              !separate ? start : allDone ? startOver : startSeparate
            }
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
                {separate && allDone
                  ? t("export.startOver")
                  : separate && finished + failed > 0
                    ? t("export.continueN", { n: clips.length - finished })
                    : t("export.exportN", { n: clips.length })}
              </>
            )}
          </button>
          {running && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => abortRef.current?.abort()}
            >
              {t("export.stop")}
            </button>
          )}
          {blobUrl && !separate && (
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
        </footer>
      </div>
    </div>
  );
}
