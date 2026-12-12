import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import ClipTimeline from "./ClipTimeline";
import Icon from "./Icon";
import {
  buildCues,
  buildWordCues,
  canExportVideo,
  exportClip,
  exportMultiClip,
  type CaptionStyle as ExportCaptionStyle,
} from "../lib/exportVideo";
import {
  DEFAULT_EDITOR_DOC,
  aspectSize,
  splitSegment,
  removeSegment,
  CLIP_STYLE_PRESETS,
  applyClipStylePreset,
  autoCaptionWords,
  applyAutoCaptions,
  applySmartReframe,
  type EditorDoc,
  type CaptionAnimation,
  type AspectRatio,
  type Segment as EditorSegment,
} from "../lib/editor";
import type { HighlightClip } from "./Highlights";

type TranscriptSegment = { start: number; end: number; text: string };

type Props = {
  clip: HighlightClip;
  sourceUrl: string;
  audioUrl?: string;
  kind: "audio" | "video";
  segments: TranscriptSegment[];
  onClose: () => void;
};

const ANIMS: CaptionAnimation[] = ["none", "karaoke", "pop", "fade", "bounce"];
const ASPECTS: AspectRatio[] = ["vertical", "square", "original"];
const ASPECT_LABELS: Record<AspectRatio, string> = {
  vertical: "9:16",
  square: "1:1",
  original: "16:9",
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export default function EditorModal({
  clip,
  sourceUrl,
  audioUrl,
  kind,
  segments,
  onClose,
}: Props) {
  const { t } = useLanguage();
  const [doc, setDoc] = React.useState<EditorDoc>(() => {
    const base = { ...DEFAULT_EDITOR_DOC };
    const words: EditorDoc["words"] = autoCaptionWords(
      segments,
      clip.start,
      clip.end
    );
    return {
      ...base,
      words,
      segments: [{ id: "s-0", start: clip.start, end: clip.end }],
      hookTitle: clip.title,
    };
  });
  const [past, setPast] = React.useState<EditorDoc[]>([]);
  const [future, setFuture] = React.useState<EditorDoc[]>([]);
  const [selectedSeg, setSelectedSeg] = React.useState<string>("s-0");
  const [playhead, setPlayhead] = React.useState<number>(clip.start);

  const [running, setRunning] = React.useState(false);
  const [pct, setPct] = React.useState(0);
  const [error, setError] = React.useState("");
  const [done, setDone] = React.useState(false);
  const [blobUrl, setBlobUrl] = React.useState("");
  const [showResult, setShowResult] = React.useState(false);
  const [playing, setPlaying] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const canvasHost = React.useRef<HTMLDivElement | null>(null);
  const mediaRef = React.useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const supported = React.useMemo(() => canExportVideo(), []);

  React.useEffect(() => () => { abortRef.current?.abort(); }, []);
  React.useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl); }, [blobUrl]);

  React.useEffect(() => {
    setShowResult(false);
    setPlaying(false);
    setPlayhead(clip.start);
    const media = mediaRef.current;
    if (media) {
      media.pause();
      try {
        media.currentTime = clip.start;
      } catch {
        // Metadata may not be ready yet.
      }
    }
  }, [sourceUrl, clip.start]);

  React.useEffect(() => {
    if (mediaRef.current) mediaRef.current.muted = muted;
  }, [muted]);

  function commit(next: EditorDoc) {
    setPast((p) => [...p.slice(-30), doc]);
    setFuture([]);
    setDoc(next);
  }

  function undo() {
    setPast((p) => {
      if (!p.length) return p;
      const prev = p[p.length - 1];
      setFuture((f) => [doc, ...f]);
      setDoc(prev);
      return p.slice(0, -1);
    });
  }

  function redo() {
    setFuture((f) => {
      if (!f.length) return f;
      const next = f[0];
      setPast((p) => [...p, doc]);
      setDoc(next);
      return f.slice(1);
    });
  }

  function patchDoc(patch: Partial<EditorDoc>) {
    commit({ ...doc, ...patch });
  }

  function patchCaption(patch: Partial<EditorDoc["captions"]>) {
    commit({ ...doc, captions: { ...doc.captions, ...patch } });
  }

  function patchFraming(patch: Partial<EditorDoc["framing"]>) {
    commit({ ...doc, framing: { ...doc.framing, ...patch } });
  }

  function patchEffects(patch: Partial<EditorDoc["effects"]>) {
    commit({ ...doc, effects: { ...doc.effects, ...patch } });
  }

  const activeSeg = doc.segments.find((s) => s.id === selectedSeg) || doc.segments[0];

  function seek(time: number) {
    const next = clamp(time, clip.start, clip.end);
    setPlayhead(next);
    const media = mediaRef.current;
    if (media) {
      try {
        media.currentTime = next;
      } catch {
        // Seeking before metadata is ready is harmless.
      }
    }
  }

  function handleLoadedMetadata() {
    const media = mediaRef.current;
    if (!media) return;
    try {
      media.currentTime = clamp(playhead, clip.start, clip.end);
    } catch {
      // Ignore browsers that reject an early seek.
    }
  }

  function handleTimeUpdate() {
    const media = mediaRef.current;
    if (!media || showResult) return;
    const time = media.currentTime;
    if (time >= clip.end - 0.02) {
      if (!media.paused) media.pause();
      setPlayhead(clip.end);
      return;
    }
    if (time >= clip.start - 0.02) setPlayhead(time);
  }

  async function togglePlay() {
    const media = mediaRef.current;
    if (!media) return;
    if (!media.paused) {
      media.pause();
      return;
    }
    if (playhead >= clip.end - 0.05) seek(clip.start);
    try {
      await media.play();
    } catch {
      // Playback can be blocked by the browser; the play button remains usable.
    }
  }

  function selectSegment(id: string) {
    setSelectedSeg(id);
    const segment = doc.segments.find((s) => s.id === id);
    if (segment) seek(segment.start);
  }

  function doSplit() {
    if (!activeSeg) return;
    const at = Math.max(activeSeg.start + 0.2, Math.min(playhead, activeSeg.end - 0.2));
    const next = splitSegment(doc, activeSeg.id, at);
    if (next !== doc) {
      commit(next);
      const newSeg = next.segments.find((s) => s.start === at);
      if (newSeg) {
        setSelectedSeg(newSeg.id);
        seek(newSeg.start);
      }
    }
  }

  function doDelete() {
    if (!activeSeg) return;
    const next = removeSegment(doc, activeSeg.id);
    if (next !== doc) {
      commit(next);
      const first = next.segments[0];
      setSelectedSeg(first?.id || "");
      if (first) seek(first.start);
    }
  }

  function doUpdateSeg(
    segId: string,
    patch: Partial<Pick<EditorSegment, "start" | "end">>
  ) {
    const index = doc.segments.findIndex((s) => s.id === segId);
    if (index < 0) return;
    const segment = doc.segments[index];
    const previous = doc.segments[index - 1];
    const next = doc.segments[index + 1];
    let start = segment.start;
    let end = segment.end;

    if (typeof patch.start === "number") {
      const lower = previous ? previous.end : clip.start;
      const upper = Math.max(lower, segment.end - 0.2);
      start = clamp(patch.start, Math.min(lower, upper), upper);
    }
    if (typeof patch.end === "number") {
      const lower = Math.max(start + 0.2, clip.start);
      const upper = next ? next.start : clip.end;
      end = clamp(patch.end, Math.min(lower, upper), Math.max(lower, upper));
    }
    if (start === segment.start && end === segment.end) return;

    commit({
      ...doc,
      segments: doc.segments.map((s) =>
        s.id === segId ? { ...s, start, end } : s
      ),
    });
  }

  function applySegments(next: EditorSegment[]) {
    commit({ ...doc, segments: next });
  }

  function applyAutoCaptionsForActive() {
    if (!activeSeg) return;
    commit(
      applyAutoCaptions(doc, segments, {
        start: activeSeg.start,
        end: activeSeg.end,
      })
    );
  }

  function smartReframeForActive() {
    if (!activeSeg) return;
    commit(
      applySmartReframe(doc, {
        start: activeSeg.start,
        end: activeSeg.end,
      })
    );
  }

  async function exportSelected() {
    if (running || !activeSeg) return;
    await runExport([activeSeg]);
  }

  async function exportAllSegments() {
    if (running || doc.segments.length === 0) return;
    await runExport(doc.segments);
  }

  async function runExport(segs: { start: number; end: number; id: string }[]) {
    if (!supported) {
      setError(t("export.unsupported"));
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setDone(false);
    setShowResult(false);
    setPct(0);
    setError("");
    mediaRef.current?.pause();
    if (canvasHost.current) canvasHost.current.replaceChildren();
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      setBlobUrl("");
    }

    const size = aspectSize(doc.framing.aspect);
    const style = (doc.captions.animation === "karaoke" ? "karaoke" : "clean") as ExportCaptionStyle;

    try {
      if (segs.length === 1) {
        const seg = segs[0];
        const cues = buildCues(segments, seg.start, seg.end);
        const wordCues =
          doc.captions.animation === "karaoke"
            ? buildWordCues(segments, seg.start, seg.end)
            : undefined;
        const { blob } = await exportClip({
          sourceUrl,
          audioUrl,
          kind,
          start: seg.start,
          end: seg.end,
          cues,
          wordCues,
          style,
          title: doc.hookTitle || clip.title,
          keywords: clip.keywords,
          width: size.width,
          height: size.height,
          detectFaces: kind === "video",
          offsetX: doc.framing.x,
          offsetY: doc.framing.y,
          editorDoc: doc,
          onProgress: (v) => setPct(v),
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
        setShowResult(true);
        const a = document.createElement("a");
        a.href = url;
        a.download = `terrastium-editor.webm`;
        a.click();
      } else {
        const clips = segs.map((seg) => ({
          start: seg.start,
          end: seg.end,
          title: doc.hookTitle || clip.title,
          cues: buildCues(segments, seg.start, seg.end),
          wordCues:
            doc.captions.animation === "karaoke"
              ? buildWordCues(segments, seg.start, seg.end)
              : undefined,
          style,
          keywords: clip.keywords,
        }));
        const { blob } = await exportMultiClip({
          sourceUrl,
          audioUrl,
          kind,
          clips,
          transition: "fade",
          transitionSeconds: 0.5,
          aspectRatio:
            doc.framing.aspect === "vertical"
              ? "9:16"
              : doc.framing.aspect === "square"
                ? "1:1"
                : "16:9",
          width: size.width,
          height: size.height,
          detectFaces: kind === "video",
          offsetX: doc.framing.x,
          offsetY: doc.framing.y,
          editorDoc: doc,
          onProgress: (v) => setPct(v),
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
        setShowResult(true);
        const a = document.createElement("a");
        a.href = url;
        a.download = `terrastium-editor-multi.webm`;
        a.click();
      }
    } catch (err) {
      const msg = String((err as Error)?.message || err);
      if (!msg.includes("ABORTED")) setError(t("export.error"));
      if (canvasHost.current) canvasHost.current.replaceChildren();
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }

  function close() {
    abortRef.current?.abort();
    onClose();
  }

  function backToEditing() {
    setShowResult(false);
    setDone(false);
    if (canvasHost.current) canvasHost.current.replaceChildren();
    seek(playhead);
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !running) close();
      }}
    >
      <div
        className="modal glass"
        role="dialog"
        aria-modal="true"
        aria-label={t("editor.title")}
        style={{ maxWidth: 900, width: "min(96vw, 900px)" }}
      >
        <header className="modal-head">
          <div>
            <h3>{t("editor.title")}</h3>
            <span className="muted mono">
              {t(doc.segments.length === 1 ? "editor.metaOne" : "editor.meta", {
                count: doc.segments.length,
                start: formatTime(activeSeg?.start ?? clip.start),
                end: formatTime(activeSeg?.end ?? clip.end),
              })}
            </span>
          </div>
          <div className="tool-actions">
            <button
              type="button"
              className="btn ghost"
              onClick={undo}
              disabled={running || past.length === 0}
            >
              {t("editor.undo")}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={redo}
              disabled={running || future.length === 0}
            >
              {t("editor.redo")}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={close}
              disabled={running}
              aria-label={t("export.close")}
            >
              ✕
            </button>
          </div>
        </header>

        <div className="editor-grid">
          <div>
            <div className={`editor-stage ${running ? "rendering" : ""}`}>
              {showResult && blobUrl ? (
                <video
                  className="editor-result-video"
                  src={blobUrl}
                  controls
                  autoPlay
                  playsInline
                />
              ) : (
                <div className={`editor-media ${kind}`}>
                  {kind === "video" ? (
                    <video
                      ref={(element) => {
                        mediaRef.current = element;
                      }}
                      src={sourceUrl}
                      preload="metadata"
                      playsInline
                      onLoadedMetadata={handleLoadedMetadata}
                      onTimeUpdate={handleTimeUpdate}
                      onPlay={() => setPlaying(true)}
                      onPause={() => setPlaying(false)}
                      onEnded={() => setPlaying(false)}
                    />
                  ) : (
                    <>
                      <audio
                        ref={(element) => {
                          mediaRef.current = element;
                        }}
                        src={sourceUrl}
                        preload="metadata"
                        onLoadedMetadata={handleLoadedMetadata}
                        onTimeUpdate={handleTimeUpdate}
                        onPlay={() => setPlaying(true)}
                        onPause={() => setPlaying(false)}
                        onEnded={() => setPlaying(false)}
                      />
                      <div className="editor-audio-visual">
                        <span className="editor-audio-icon">
                          <Icon name="waveform" size={28} />
                        </span>
                        <span className="muted tiny">{t("editor.audioPreview")}</span>
                      </div>
                    </>
                  )}

                  <div className="editor-playbar">
                    <button
                      type="button"
                      className="editor-playbtn"
                      onClick={togglePlay}
                      aria-label={playing ? t("editor.pause") : t("editor.play")}
                    >
                      <Icon name={playing ? "pause" : "play"} size={16} />
                    </button>
                    <button
                      type="button"
                      className="editor-iconbtn"
                      onClick={() => seek(clip.start)}
                      aria-label={t("editor.restart")}
                    >
                      <Icon name="rotate-ccw" size={14} />
                    </button>
                    <span className="editor-time mono">
                      {formatTime(playhead)} / {formatTime(clip.end)}
                    </span>
                    <span className="editor-playbar-spacer" />
                    <button
                      type="button"
                      className={`editor-iconbtn ${muted ? "active" : ""}`}
                      onClick={() => setMuted((value) => !value)}
                      aria-label={muted ? t("editor.unmute") : t("editor.mute")}
                    >
                      <Icon name={muted ? "volume-off" : "volume"} size={15} />
                    </button>
                  </div>
                </div>
              )}
              <div
                className={`canvas-host ${showResult ? "canvas-hidden" : ""}`}
                ref={canvasHost}
              />
            </div>

            {running && (
              <div className="extract" style={{ marginTop: 8 }}>
                <div className="quota-row">
                  <span>{t("export.exporting")}</span>
                  <span className="mono">{Math.round(pct)}%</span>
                </div>
                <div className="quota-bar">
                  <div style={{ width: `${Math.max(2, pct)}%` }} />
                </div>
              </div>
            )}
            {error && <p className="status error">{error}</p>}
            {done && showResult && <p className="status">{t("export.done")}</p>}

            <div className="editor-timeline">
              <div className="editor-timeline-head">
                <span className="muted tiny">{t("editor.timeline")}</span>
                <span className="muted tiny mono">{formatTime(playhead)}</span>
              </div>
              <ClipTimeline
                clipStart={clip.start}
                clipEnd={clip.end}
                segments={doc.segments}
                selectedId={selectedSeg}
                playhead={playhead}
                disabled={running}
                onSelect={selectSegment}
                onSeek={seek}
                onChange={applySegments}
              />
              <div className="editor-timeline-actions">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={doSplit}
                  disabled={running || !activeSeg}
                >
                  <Icon name="scissors" size={13} />
                  {t("editor.split")}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={doDelete}
                  disabled={running || doc.segments.length <= 1}
                >
                  <Icon name="close" size={13} />
                  {t("editor.delete")}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={applyAutoCaptionsForActive}
                  disabled={running || !activeSeg}
                >
                  <Icon name="captions" size={13} />
                  {t("editor.autoCaptions")}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={smartReframeForActive}
                  disabled={running || !activeSeg}
                >
                  <Icon name="wand" size={13} />
                  {t("editor.smartReframe")}
                </button>
              </div>
              <div className="editor-seg-list">
                {doc.segments.map((seg) => (
                  <div
                    key={seg.id}
                    className={`editor-segment ${selectedSeg === seg.id ? "active" : ""}`}
                    onClick={() => selectSegment(seg.id)}
                  >
                    <input
                      type="radio"
                      name="seg"
                      checked={selectedSeg === seg.id}
                      onChange={() => selectSegment(seg.id)}
                    />
                    <label className="editor-seg-field">
                      <span>{t("editor.start")}</span>
                      <input
                        className="trim-input"
                        type="number"
                        step="0.1"
                        value={seg.start}
                        disabled={running}
                        onChange={(e) =>
                          doUpdateSeg(seg.id, { start: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label className="editor-seg-field">
                      <span>{t("editor.end")}</span>
                      <input
                        className="trim-input"
                        type="number"
                        step="0.1"
                        value={seg.end}
                        disabled={running}
                        onChange={(e) =>
                          doUpdateSeg(seg.id, { end: Number(e.target.value) })
                        }
                      />
                    </label>
                    <span className="muted tiny mono">
                      {Math.max(0, Math.round((seg.end - seg.start) * 10) / 10)}s
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="editor-side">
            <label className="muted tiny">
              {t("editor.hook")}
              <input
                className="trim-input"
                style={{ width: "100%", marginTop: 4 }}
                value={doc.hookTitle || ""}
                disabled={running}
                onChange={(e) => patchDoc({ hookTitle: e.target.value })}
              />
            </label>

            <div className="style-row">
              <span className="muted tiny">{t("editor.preset")}</span>
              <div className="style-chips">
                {CLIP_STYLE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="style-chip"
                    disabled={running}
                    onClick={() => commit(applyClipStylePreset(doc, p.id))}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="style-row">
              <span className="muted tiny">{t("editor.aspect")}</span>
              <div className="style-chips">
                {ASPECTS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={`style-chip ${doc.framing.aspect === a ? "active" : ""}`}
                    disabled={running}
                    onClick={() => patchFraming({ aspect: a })}
                  >
                    {ASPECT_LABELS[a]}
                  </button>
                ))}
              </div>
            </div>

            <div className="style-row">
              <span className="muted tiny">{t("editor.captionAnimation")}</span>
              <div className="style-chips">
                {ANIMS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={`style-chip ${doc.captions.animation === a ? "active" : ""}`}
                    disabled={running}
                    onClick={() => patchCaption({ animation: a })}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>

            <label className="slider-row">
              <span>{t("editor.size")}</span>
              <input
                type="range"
                min={28}
                max={90}
                value={doc.captions.size}
                disabled={running}
                onChange={(e) => patchCaption({ size: Number(e.target.value) })}
              />
            </label>
            <label className="slider-row">
              <span>{t("editor.yPos")}</span>
              <input
                type="range"
                min={40}
                max={95}
                value={Math.round(doc.captions.y * 100)}
                disabled={running}
                onChange={(e) => patchCaption({ y: Number(e.target.value) / 100 })}
              />
            </label>
            <label className="frame-control">
              <input
                type="checkbox"
                checked={!!doc.captions.uppercase}
                disabled={running}
                onChange={(e) => patchCaption({ uppercase: e.target.checked })}
              />
              {t("editor.uppercase")}
            </label>
            <label className="frame-control">
              <input
                type="checkbox"
                checked={doc.captions.wordBox}
                disabled={running}
                onChange={(e) => patchCaption({ wordBox: e.target.checked })}
              />
              {t("editor.wordBox")}
            </label>

            <div className="muted tiny" style={{ marginTop: 4 }}>
              {t("editor.framing")}
            </div>
            <label className="slider-row">
              <span>{t("editor.zoom")}</span>
              <input
                type="range"
                min={50}
                max={200}
                value={Math.round(doc.framing.zoom * 100)}
                disabled={running}
                onChange={(e) => patchFraming({ zoom: Number(e.target.value) / 100 })}
              />
            </label>
            <label className="slider-row">
              <span>{t("editor.x")}</span>
              <input
                type="range"
                min={-100}
                max={100}
                value={Math.round(doc.framing.x * 100)}
                disabled={running}
                onChange={(e) => patchFraming({ x: Number(e.target.value) / 100 })}
              />
            </label>
            <label className="slider-row">
              <span>{t("editor.y")}</span>
              <input
                type="range"
                min={-100}
                max={100}
                value={Math.round(doc.framing.y * 100)}
                disabled={running}
                onChange={(e) => patchFraming({ y: Number(e.target.value) / 100 })}
              />
            </label>

            <div className="muted tiny" style={{ marginTop: 4 }}>
              {t("editor.effects")}
            </div>
            <label className="slider-row">
              <span>{t("editor.bright")}</span>
              <input
                type="range"
                min={50}
                max={150}
                value={Math.round(doc.effects.brightness * 100)}
                disabled={running}
                onChange={(e) => patchEffects({ brightness: Number(e.target.value) / 100 })}
              />
            </label>
            <label className="slider-row">
              <span>{t("editor.contrast")}</span>
              <input
                type="range"
                min={50}
                max={150}
                value={Math.round(doc.effects.contrast * 100)}
                disabled={running}
                onChange={(e) => patchEffects({ contrast: Number(e.target.value) / 100 })}
              />
            </label>
            <label className="slider-row">
              <span>{t("editor.saturation")}</span>
              <input
                type="range"
                min={0}
                max={200}
                value={Math.round(doc.effects.saturation * 100)}
                disabled={running}
                onChange={(e) => patchEffects({ saturation: Number(e.target.value) / 100 })}
              />
            </label>
          </div>
        </div>

        <div className="tool-actions modal-actions">
          <button
            type="button"
            className="btn primary"
            onClick={exportSelected}
            disabled={running || !supported || !activeSeg}
          >
            {running ? t("export.exporting") : t("editor.exportSegment")}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={exportAllSegments}
            disabled={running || !supported || doc.segments.length < 2}
          >
            {t("editor.exportAll")}
          </button>
          {showResult && (
            <button type="button" className="btn ghost" onClick={backToEditing}>
              {t("editor.editAgain")}
            </button>
          )}
          {blobUrl && (
            <a className="btn ghost" href={blobUrl} download="terrastium-editor.webm">
              {t("export.again")}
            </a>
          )}
          <button type="button" className="btn ghost" onClick={close} disabled={running}>
            {t("export.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
