import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import {
  buildCues,
  buildWordCues,
  canExportVideo,
  exportMultiClip,
  type CaptionStyle,
  type MultiClipSegment,
  type TransitionType,
} from "../lib/exportVideo";
import type { HighlightClip } from "./Highlights";

type Segment = { start: number; end: number; text: string };

const TRANSITIONS: TransitionType[] = ["none", "fade", "slide", "wipe"];
const ASPECTS: { value: "9:16" | "1:1" | "16:9"; label: string }[] = [
  { value: "9:16", label: "9:16" },
  { value: "1:1", label: "1:1" },
  { value: "16:9", label: "16:9" },
];

const STYLE_CATEGORIES = {
  basic: ["clean", "bold", "box", "karaoke"] as CaptionStyle[],
  creator: ["hormozi", "mrbeast", "tiktok", "highlight"] as CaptionStyle[],
  pro: ["podcast", "minimal", "cinematic"] as CaptionStyle[],
};

const ASPECT_SIZES: Record<string, { width: number; height: number }> = {
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 720, height: 720 },
  "16:9": { width: 1280, height: 720 },
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function ExportMultiModal({
  clips,
  sourceUrl,
  audioUrl,
  kind,
  segments,
  onClose,
}: {
  clips: HighlightClip[];
  sourceUrl: string;
  audioUrl?: string;
  kind: "audio" | "video";
  segments: Segment[];
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const [style, setStyle] = React.useState<CaptionStyle>("clean");
  const [transition, setTransition] = React.useState<TransitionType>("fade");
  const [aspect, setAspect] = React.useState<"9:16" | "1:1" | "16:9">("9:16");
  const [transitionSeconds, setTransitionSeconds] = React.useState(1);
  const [running, setRunning] = React.useState(false);
  const [pct, setPct] = React.useState(0);
  const [error, setError] = React.useState("");
  const [done, setDone] = React.useState(false);
  const [blobUrl, setBlobUrl] = React.useState("");
  const abortRef = React.useRef<AbortController | null>(null);
  const supported = React.useMemo(() => canExportVideo(), []);
  const size = ASPECT_SIZES[aspect];

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  React.useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  const totalDuration = React.useMemo(
    () =>
      clips.reduce(
        (sum, c) => sum + (c.end - c.start) + (c.end > c.start ? transitionSeconds : 0),
        0
      ),
    [clips, transitionSeconds]
  );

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
    if (totalDuration > 120) {
      setError("Total durasi terlalu panjang (maks 120 detik).");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setDone(false);
    setPct(0);
    setError("");

    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      setBlobUrl("");
    }

    const animatedStyles: CaptionStyle[] = ["karaoke", "hormozi", "mrbeast", "tiktok", "highlight", "box"];
    const multiClips: MultiClipSegment[] = clips.map((c) => ({
      start: c.start,
      end: c.end,
      title: c.title,
      cues: buildCues(segments, c.start, c.end),
      wordCues: animatedStyles.includes(style) ? buildWordCues(segments, c.start, c.end) : undefined,
      style,
      keywords: c.keywords,
    }));

    try {
      const { blob } = await exportMultiClip({
        sourceUrl,
        audioUrl,
        kind,
        clips: multiClips,
        transition,
        transitionSeconds,
        aspectRatio: aspect,
        width: size.width,
        height: size.height,
        detectFaces: kind === "video",
        onProgress: (value) => setPct(value),
        signal: controller.signal,
      });

      const url = URL.createObjectURL(blob);
      setBlobUrl(url);
      setDone(true);

      const link = document.createElement("a");
      link.href = url;
      link.download = `terrastium-multi-${formatTime(clips[0].start).replace(":", "-")}.webm`;
      link.click();
    } catch (err) {
      const message = String((err as Error)?.message || err);
      if (!message.includes("ABORTED")) {
        setError(
          message.includes("UNSUPPORTED") || message.includes("NO_CAPTURE")
            ? t("export.unsupported")
            : message.includes("TOO_LONG")
              ? "Total durasi terlalu panjang."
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
            <h3>{t("export.multiTitle")}</h3>
            <span className="muted mono">
              {clips.length} klip · {formatTime(0)}–{formatTime(totalDuration)} ·
              {Math.round(totalDuration)} detik
            </span>
          </div>
          <button
            type="button"
            className="btn ghost"
            onClick={close}
            disabled={running}
          >
            ✕
          </button>
        </header>

        <p className="muted">{t("export.multiSubtitle")}</p>

        <div className="style-row">
          <span className="muted tiny">{t("export.style")}</span>
          <div className="style-chips">
            {Object.entries(STYLE_CATEGORIES).map(([category, styles]) => (
              <React.Fragment key={category}>
                <span className="style-category">{t(`export.category.${category}`) || category}</span>
                {styles.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`style-chip ${style === item ? "active" : ""}`}
                    onClick={() => setStyle(item)}
                    disabled={running}
                  >
                    {t(`export.${item}`)}
                  </button>
                ))}
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className="style-row">
          <span className="muted tiny">{t("export.transition")}</span>
          <div className="style-chips">
            {TRANSITIONS.map((item) => (
              <button
                key={item}
                type="button"
                className={`style-chip ${transition === item ? "active" : ""}`}
                onClick={() => setTransition(item)}
                disabled={running}
              >
                {t(`export.transition${item.charAt(0).toUpperCase() + item.slice(1)}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="style-row">
          <span className="muted tiny">{t("export.aspectRatio")}</span>
          <div className="style-chips">
            {ASPECTS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`style-chip ${aspect === item.value ? "active" : ""}`}
                onClick={() => setAspect(item.value)}
                disabled={running}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="style-row">
          <span className="muted tiny">{t("export.transitionSeconds")}</span>
          <input
            type="number"
            step="0.5"
            min="0"
            max="5"
            value={transitionSeconds}
            onChange={(e) => setTransitionSeconds(Number(e.target.value) || 0)}
            disabled={running}
            className="trim-input"
          />
        </div>

        <div className="preview-box">
          {!running && !done && (
            <span className="muted">{t("export.previewHint")}</span>
          )}
        </div>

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
            {running ? t("export.exporting") : t("export.exportAll")}
          </button>
          {blobUrl && (
            <a className="btn ghost" href={blobUrl} download="terrastium-multi.webm">
              {t("export.again")}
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
