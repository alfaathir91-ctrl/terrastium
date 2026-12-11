import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import {
  buildCues,
  buildWordCues,
  canExportVideo,
  exportClip,
  type CaptionStyle,
  type CaptionOptions,
} from "../lib/exportVideo";
import type { HighlightClip } from "./Highlights";

type Segment = { start: number; end: number; text: string };

type Props = {
  clip: HighlightClip;
  sourceUrl: string;
  audioUrl?: string;
  kind: "audio" | "video";
  segments: Segment[];
  onClose: () => void;
};

const STYLES: CaptionStyle[] = [
  "clean", "bold", "box", "karaoke",
  "hormozi", "mrbeast", "podcast", "tiktok",
  "highlight", "minimal", "cinematic"
];

const STYLE_CATEGORIES = {
  basic: ["clean", "bold", "box", "karaoke"],
  creator: ["hormozi", "mrbeast", "tiktok", "highlight"],
  pro: ["podcast", "minimal", "cinematic"],
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function ExportModal({
  clip,
  sourceUrl,
  audioUrl,
  kind,
  segments,
  onClose,
}: Props) {
  const { t } = useLanguage();
  const [style, setStyle] = React.useState<CaptionStyle>("clean");
  const styleRef = React.useRef<CaptionStyle>("clean");
  const [running, setRunning] = React.useState(false);
  const [pct, setPct] = React.useState(0);
  const [error, setError] = React.useState("");
  const [blobUrl, setBlobUrl] = React.useState("");
  const [done, setDone] = React.useState(false);
  const [detectFaces, setDetectFaces] = React.useState(false);
  const [offsetX, setOffsetX] = React.useState(0);
  const [offsetY, setOffsetY] = React.useState(0);
  const [faceStatus, setFaceStatus] = React.useState<"idle" | "found" | "none">("idle");
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const [captionOptions, setCaptionOptions] = React.useState<Partial<CaptionOptions>>({});
  
  const canvasHost = React.useRef<HTMLDivElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const supported = React.useMemo(() => canExportVideo(), []);
  const faceDetectSupported = React.useMemo(
    () => typeof window !== "undefined" && !!((window as any).FaceDetector),
    []
  );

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
    setCaptionOptions({}); // reset custom options when style changes
  }

  function updateCaptionOption<K extends keyof CaptionOptions>(key: K, value: CaptionOptions[K]) {
    setCaptionOptions(prev => ({ ...prev, [key]: value }));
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
    const wordCues = ["karaoke", "hormozi", "mrbeast", "tiktok", "highlight", "box"].includes(styleRef.current)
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
        captionOptions,
        title: clip.title,
        keywords: clip.keywords,
        detectFaces: kind === "video" ? detectFaces : false,
        offsetX,
        offsetY,
        onFace: (found, fx, fy) => {
          setFaceStatus(found ? "found" : "none");
        },
        onProgress: (value) => setPct(value),
        onCanvas: (canvas) => {
          const host = canvasHost.current;
          if (!host) return;
          host.replaceChildren();
          canvas.style.width = "100%";
          canvas.style.display = "block";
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

  const styleLabel = (s: CaptionStyle) => t(`export.${s}`) || s;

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
            ✕
          </button>
        </header>

        <p className="muted">{t("export.subtitle")}</p>

        {/* Style selector with categories */}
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
                    onClick={() => chooseStyle(item)}
                    disabled={running}
                  >
                    {styleLabel(item)}
                  </button>
                ))}
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* Advanced options toggle */}
        <button
          type="button"
          className="btn ghost advanced-toggle"
          onClick={() => setShowAdvanced(!showAdvanced)}
          disabled={running}
        >
          {showAdvanced ? "▲" : "▼"} {t(showAdvanced ? "export.hideAdvanced" : "export.showAdvanced")}
        </button>

        {showAdvanced && (
          <div className="advanced-options">
            <div className="style-row">
              <span className="muted tiny">{t("export.animation")}</span>
              <select
                value={captionOptions.animation || "none"}
                onChange={(e) => updateCaptionOption("animation", e.target.value as CaptionOptions["animation"])}
                disabled={running}
                className="style-select"
              >
                <option value="none">{t("export.anim.none")}</option>
                <option value="pop">{t("export.anim.pop")}</option>
                <option value="bounce">{t("export.anim.bounce")}</option>
                <option value="slide-up">{t("export.anim.slideUp")}</option>
                <option value="slide-down">{t("export.anim.slideDown")}</option>
                <option value="fade">{t("export.anim.fade")}</option>
                <option value="scale">{t("export.anim.scale")}</option>
                <option value="shake">{t("export.anim.shake")}</option>
                <option value="typewriter">{t("export.anim.typewriter")}</option>
              </select>
            </div>

            <div className="style-row">
              <span className="muted tiny">{t("export.emojiMode")}</span>
              <select
                value={captionOptions.emojiMode || "none"}
                onChange={(e) => updateCaptionOption("emojiMode", e.target.value as CaptionOptions["emojiMode"])}
                disabled={running}
                className="style-select"
              >
                <option value="none">{t("export.emoji.none")}</option>
                <option value="auto">{t("export.emoji.auto")}</option>
                <option value="start">{t("export.emoji.start")}</option>
                <option value="end">{t("export.emoji.end")}</option>
                <option value="both">{t("export.emoji.both")}</option>
              </select>
            </div>

            <div className="style-row">
              <span className="muted tiny">{t("export.fontSize")}</span>
              <input
                type="range"
                min="24"
                max="72"
                step="2"
                value={captionOptions.fontSize || 46}
                onChange={(e) => updateCaptionOption("fontSize", Number(e.target.value))}
                disabled={running}
              />
              <span className="mono tiny">{captionOptions.fontSize || 46}px</span>
            </div>

            <div className="style-row">
              <span className="muted tiny">{t("export.position")}</span>
              <div className="position-controls">
                <label>
                  <span className="muted tiny">Y</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={(captionOptions.yPosition || 0.82) * 100}
                    onChange={(e) => updateCaptionOption("yPosition", Number(e.target.value) / 100)}
                    disabled={running}
                  />
                </label>
                <label>
                  <span className="muted tiny">X</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={(captionOptions.xPosition || 0.5) * 100}
                    onChange={(e) => updateCaptionOption("xPosition", Number(e.target.value) / 100)}
                    disabled={running}
                  />
                </label>
              </div>
            </div>

            <div className="style-row">
              <span className="muted tiny">{t("export.uppercase")}</span>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={captionOptions.uppercase || false}
                  onChange={(e) => updateCaptionOption("uppercase", e.target.checked)}
                  disabled={running}
                />
                <span className="toggle-slider"></span>
              </label>
            </div>

            <div className="style-row">
              <span className="muted tiny">{t("export.highlightKeywords")}</span>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={captionOptions.highlightKeywords ?? true}
                  onChange={(e) => updateCaptionOption("highlightKeywords", e.target.checked)}
                  disabled={running}
                />
                <span className="toggle-slider"></span>
              </label>
            </div>
          </div>
        )}

        {kind === "video" && faceDetectSupported && (
          <div className="style-row">
            <label className="frame-control">
              <input
                type="checkbox"
                checked={detectFaces}
                onChange={(e) => setDetectFaces(e.target.checked)}
                disabled={running}
              />
              {t("export.faceDetect")}
              {faceStatus === "found" && (
                <span className="muted tiny">✓ {t("export.faceFound")}</span>
              )}
              {faceStatus === "none" && detectFaces && (
                <span className="muted tiny">{t("export.faceNone")}</span>
              )}
            </label>
            <div className="frame-sliders">
              <div className="slider-row">
                <label>{t("export.frameX")}</label>
                <input
                  type="range"
                  min="-100"
                  max="100"
                  step="5"
                  value={offsetX * 100}
                  onChange={(e) => setOffsetX(Number(e.target.value) / 100)}
                  disabled={running || !detectFaces}
                />
              </div>
              <div className="slider-row">
                <label>{t("export.frameY")}</label>
                <input
                  type="range"
                  min="-100"
                  max="100"
                  step="5"
                  value={offsetY * 100}
                  onChange={(e) => setOffsetY(Number(e.target.value) / 100)}
                  disabled={running || !detectFaces}
                />
              </div>
            </div>
          </div>
        )}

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
