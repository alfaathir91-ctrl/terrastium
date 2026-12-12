import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import {
  buildCues,
  buildWordCues,
  canExportVideo,
  exportClip,
  type CaptionStyle,
} from "../lib/exportVideo";
import type { HighlightClip } from "./Highlights";

type Segment = { start: number; end: number; text: string };

type Props = {
  clip: HighlightClip;
  sourceUrl: string;
  audioUrl?: string;
  kind: "audio" | "video";
  segments: Segment[];
  aspectRatio?: "9:16" | "1:1" | "16:9";
  initialStyle?: CaptionStyle;
  onClose: () => void;
};

const BASIC_STYLES: CaptionStyle[] = ["clean", "bold", "box", "karaoke"];

const ASPECT_SIZES: Record<string, { width: number; height: number }> = {
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 720, height: 720 },
  "16:9": { width: 1280, height: 720 },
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

    if (canvasHost.current) canvasHost.current.replaceChildren();
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      setBlobUrl("");
    }

    const cues = buildCues(segments, clip.start, clip.end);
    const wordCues =
      styleRef.current === "karaoke"
        ? buildWordCues(segments, clip.start, clip.end)
        : undefined;

    try {
      const { blob } = await exportClip({
        sourceUrl,
        audioUrl,
        kind,
        start: clip.start,
        end: clip.end,
        cues,
        wordCues,
        style: styleRef.current,
        title: clip.title,
        keywords: clip.keywords,
        detectFaces: kind === "video",
        width: ASPECT_SIZES[aspectRatio]?.width ?? 720,
        height: ASPECT_SIZES[aspectRatio]?.height ?? 1280,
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

      const link = document.createElement("a");
      link.href = url;
      link.download = `terrastium-${formatTime(clip.start).replace(":", "-")}.webm`;
      link.click();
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
              {formatTime(clip.start)} – {formatTime(clip.end)} ·{" "}
              {Math.max(1, Math.round(clip.end - clip.start))}s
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
          <span className="muted tiny">{t("export.style")}</span>
          <div className="style-chips">
            {BASIC_STYLES.map((item) => (
              <button
                key={item}
                type="button"
                className={`style-chip ${style === item ? "active" : ""}`}
                onClick={() => chooseStyle(item)}
                disabled={running}
              >
                {t(`export.${item}`) || item}
              </button>
            ))}
          </div>
        </div>

        <div className="preview-box">
          {!running && !done && (
            <span className="muted">{t("export.previewHint")}</span>
          )}
          <div className="canvas-host" ref={canvasHost} />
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
            <a className="btn ghost" href={blobUrl} download="terrastium-clip.webm">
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
