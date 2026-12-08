import React from "react";
import { useLanguage } from "../hooks/useLanguage";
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
  updateSegment,
  CLIP_STYLE_PRESETS,
  applyClipStylePreset,
  type EditorDoc,
  type CaptionAnimation,
  type AspectRatio,
} from "../lib/editor";
import type { HighlightClip } from "./Highlights";

type Segment = { start: number; end: number; text: string };

type Props = {
  clip: HighlightClip;
  sourceUrl: string;
  kind: "audio" | "video";
  segments: Segment[];
  onClose: () => void;
};

const ANIMS: CaptionAnimation[] = ["none", "karaoke", "pop", "fade", "bounce"];
const ASPECTS: AspectRatio[] = ["vertical", "square", "original"];

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function EditorModal({ clip, sourceUrl, kind, segments, onClose }: Props) {
  const { t } = useLanguage();
  const [doc, setDoc] = React.useState<EditorDoc>(() => {
    const base = { ...DEFAULT_EDITOR_DOC };
    const words: any[] = [];
    let wid = 0;
    for (const seg of segments) {
      const s = Math.max(seg.start, clip.start);
      const e = Math.min(seg.end, clip.end);
      if (e - s < 0.1) continue;
      const text = seg.text.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const parts = text.split(/\s+/);
      const dur = e - s;
      let cur = s;
      for (const p of parts) {
        const clean = p.replace(/[.,!?;:]$/, "").trim();
        if (!clean) continue;
        const share = (clean.length / Math.max(1, text.replace(/\s+/g, "").length)) * dur;
        words.push({ id: `w-${wid++}`, start: cur, end: cur + share, text: clean, highlight: false });
        cur += share;
      }
    }
    return { ...base, words, segments: [{ id: "s-0", start: clip.start, end: clip.end }], hookTitle: clip.title };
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
  const canvasHost = React.useRef<HTMLDivElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const supported = React.useMemo(() => canExportVideo(), []);

  React.useEffect(() => () => { abortRef.current?.abort(); }, []);
  React.useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl); }, [blobUrl]);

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

  function patchDoc(patch: Partial<EditorDoc>) { commit({ ...doc, ...patch }); }
  function patchCaption(patch: Partial<EditorDoc["captions"]>) { commit({ ...doc, captions: { ...doc.captions, ...patch } }); }
  function patchFraming(patch: Partial<EditorDoc["framing"]>) { commit({ ...doc, framing: { ...doc.framing, ...patch } }); }
  function patchEffects(patch: Partial<EditorDoc["effects"]>) { commit({ ...doc, effects: { ...doc.effects, ...patch } }); }

  const activeSeg = doc.segments.find((s) => s.id === selectedSeg) || doc.segments[0];

  function doSplit() {
    if (!activeSeg) return;
    const at = Math.max(activeSeg.start + 0.2, Math.min(playhead, activeSeg.end - 0.2));
    const next = splitSegment(doc, activeSeg.id, at);
    if (next !== doc) {
      commit(next);
      const newSeg = next.segments.find((s) => s.start === at);
      if (newSeg) setSelectedSeg(newSeg.id);
    }
  }
  function doDelete() {
    if (!activeSeg) return;
    const next = removeSegment(doc, activeSeg.id);
    if (next !== doc) {
      commit(next);
      setSelectedSeg(next.segments[0]?.id || "");
    }
  }
  function doUpdateSeg(segId: string, patch: Partial<Pick<Segment, "start" | "end">>) {
    commit(updateSegment(doc, segId, patch));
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
    if (!supported) { setError(t("export.unsupported")); return; }
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true); setDone(false); setPct(0); setError("");
    if (canvasHost.current) canvasHost.current.replaceChildren();
    if (blobUrl) { URL.revokeObjectURL(blobUrl); setBlobUrl(""); }

    const size = aspectSize(doc.framing.aspect);
    const style = (doc.captions.animation === "karaoke" ? "karaoke" : "clean") as ExportCaptionStyle;

    try {
      if (segs.length === 1) {
        const seg = segs[0];
        const cues = buildCues(segments, seg.start, seg.end);
        const wordCues = doc.captions.animation === "karaoke" ? buildWordCues(segments, seg.start, seg.end) : undefined;
        const { blob } = await exportClip({
          sourceUrl, kind, start: seg.start, end: seg.end, cues, wordCues, style,
          title: doc.hookTitle || clip.title, keywords: clip.keywords,
          width: size.width, height: size.height,
          detectFaces: kind === "video", offsetX: doc.framing.x, offsetY: doc.framing.y,
          editorDoc: doc,
          onProgress: (v) => setPct(v),
          onCanvas: (canvas) => { const host = canvasHost.current; if (!host) return; host.replaceChildren(); canvas.style.width = "100%"; canvas.style.display = "block"; canvas.style.borderRadius = "12px"; host.appendChild(canvas); },
          signal: controller.signal,
        });
        const url = URL.createObjectURL(blob); setBlobUrl(url); setDone(true);
        const a = document.createElement("a"); a.href = url; a.download = `terrastium-editor.webm`; a.click();
      } else {
        const clips = segs.map((seg) => ({
          start: seg.start, end: seg.end, title: doc.hookTitle || clip.title,
          cues: buildCues(segments, seg.start, seg.end),
          wordCues: doc.captions.animation === "karaoke" ? buildWordCues(segments, seg.start, seg.end) : undefined,
          style, keywords: clip.keywords,
        }));
        const { blob } = await exportMultiClip({
          sourceUrl, kind, clips, transition: "fade", transitionSeconds: 0.5,
          aspectRatio: doc.framing.aspect === "vertical" ? "9:16" : doc.framing.aspect === "square" ? "1:1" : "16:9",
          width: size.width, height: size.height,
          detectFaces: kind === "video", offsetX: doc.framing.x, offsetY: doc.framing.y,
          editorDoc: doc,
          onProgress: (v) => setPct(v),
          onCanvas: (canvas) => { const host = canvasHost.current; if (!host) return; host.replaceChildren(); canvas.style.width = "100%"; canvas.style.display = "block"; canvas.style.borderRadius = "12px"; host.appendChild(canvas); },
          signal: controller.signal,
        });
        const url = URL.createObjectURL(blob); setBlobUrl(url); setDone(true);
        const a = document.createElement("a"); a.href = url; a.download = `terrastium-editor-multi.webm`; a.click();
      }
    } catch (err) {
      const msg = String((err as Error)?.message || err);
      if (!msg.includes("ABORTED")) setError(t("export.error"));
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }

  function close() { abortRef.current?.abort(); onClose(); }

  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget && !running) close(); }}>
      <div className="modal glass" role="dialog" aria-modal="true" style={{ maxWidth: 860, width: "min(96vw, 860px)" }}>
        <header className="modal-head">
          <div>
            <h3>Editor klip (Supoclip-style)</h3>
            <span className="muted mono">{doc.segments.length} segmen · {formatTime(activeSeg?.start ?? clip.start)} – {formatTime(activeSeg?.end ?? clip.end)}</span>
          </div>
          <div className="tool-actions">
            <button type="button" className="btn ghost" onClick={undo} disabled={running || past.length === 0}>Undo</button>
            <button type="button" className="btn ghost" onClick={redo} disabled={running || future.length === 0}>Redo</button>
            <button type="button" className="btn ghost" onClick={close} disabled={running}>✕</button>
          </div>
        </header>

        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 12 }}>
          <div>
            <div className="preview-box" style={{ minHeight: 220 }}>
              {!running && !done && <span className="muted">Preview akan muncul saat ekspor.</span>}
              <div className="canvas-host" ref={canvasHost} />
            </div>
            {running && (
              <div className="extract" style={{ marginTop: 8 }}>
                <div className="quota-row"><span>{t("export.exporting")}</span><span className="mono">{Math.round(pct)}%</span></div>
                <div className="quota-bar"><div style={{ width: `${Math.max(2, pct)}%` }} /></div>
              </div>
            )}
            {error && <p className="status error">{error}</p>}
            {done && <p className="status">{t("export.done")}</p>}

            <div style={{ marginTop: 10 }}>
              <div className="muted tiny" style={{ marginBottom: 6 }}>Timeline / segments</div>
              <label className="slider-row"><span>Playhead</span><input type="range" min={Math.floor(clip.start)} max={Math.ceil(clip.end)} step={0.1} value={playhead} onChange={(e) => setPlayhead(Number(e.target.value))} /></label>
              <div style={{ display: "flex", gap: 6, margin: "6px 0", flexWrap: "wrap" }}>
                <button type="button" className="btn ghost" onClick={doSplit} disabled={running || !activeSeg}>Split di playhead</button>
                <button type="button" className="btn ghost" onClick={doDelete} disabled={running || doc.segments.length <= 1}>Hapus segmen</button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 160, overflow: "auto" }}>
                {doc.segments.map((seg) => (
                  <div key={seg.id} style={{ display: "grid", gridTemplateColumns: "auto 1fr 1fr auto", gap: 6, alignItems: "center", padding: 6, border: selectedSeg === seg.id ? "1px solid var(--accent)" : "1px solid var(--border)", borderRadius: 8 }}>
                    <input type="radio" name="seg" checked={selectedSeg === seg.id} onChange={() => { setSelectedSeg(seg.id); setPlayhead(seg.start); }} />
                    <input className="trim-input" type="number" step="0.1" value={seg.start} onChange={(e) => doUpdateSeg(seg.id, { start: Number(e.target.value) })} />
                    <input className="trim-input" type="number" step="0.1" value={seg.end} onChange={(e) => doUpdateSeg(seg.id, { end: Number(e.target.value) })} />
                    <span className="muted tiny mono">{Math.max(0, Math.round((seg.end - seg.start) * 10) / 10)}s</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13 }}>
            <label className="muted tiny">Hook title
              <input className="trim-input" style={{ width: "100%", marginTop: 4 }} value={doc.hookTitle || ""} onChange={(e) => patchDoc({ hookTitle: e.target.value })} />
            </label>

            <div className="style-row">
              <span className="muted tiny">Style preset</span>
              <div className="style-chips">
                {CLIP_STYLE_PRESETS.map((p) => (
                  <button key={p.id} type="button" className="style-chip" onClick={() => commit(applyClipStylePreset(doc, p.id))}>{p.name}</button>
                ))}
              </div>
            </div>

            <div className="style-row">
              <span className="muted tiny">Aspect</span>
              <div className="style-chips">
                {ASPECTS.map((a) => (<button key={a} type="button" className={`style-chip ${doc.framing.aspect === a ? "active" : ""}`} onClick={() => patchFraming({ aspect: a })}>{a}</button>))}
              </div>
            </div>

            <div className="style-row">
              <span className="muted tiny">Caption animation</span>
              <div className="style-chips">
                {ANIMS.map((a) => (<button key={a} type="button" className={`style-chip ${doc.captions.animation === a ? "active" : ""}`} onClick={() => patchCaption({ animation: a })}>{a}</button>))}
              </div>
            </div>

            <label className="slider-row"><span>Size</span><input type="range" min={28} max={90} value={doc.captions.size} onChange={(e) => patchCaption({ size: Number(e.target.value) })} /></label>
            <label className="slider-row"><span>Y pos</span><input type="range" min={40} max={95} value={Math.round(doc.captions.y * 100)} onChange={(e) => patchCaption({ y: Number(e.target.value) / 100 })} /></label>
            <label className="frame-control"><input type="checkbox" checked={!!doc.captions.uppercase} onChange={(e) => patchCaption({ uppercase: e.target.checked })} /> Uppercase</label>
            <label className="frame-control"><input type="checkbox" checked={doc.captions.wordBox} onChange={(e) => patchCaption({ wordBox: e.target.checked })} /> Word box</label>

            <div className="muted tiny" style={{ marginTop: 4 }}>Framing</div>
            <label className="slider-row"><span>Zoom</span><input type="range" min={50} max={200} value={Math.round(doc.framing.zoom * 100)} onChange={(e) => patchFraming({ zoom: Number(e.target.value) / 100 })} /></label>
            <label className="slider-row"><span>X</span><input type="range" min={-100} max={100} value={Math.round(doc.framing.x * 100)} onChange={(e) => patchFraming({ x: Number(e.target.value) / 100 })} /></label>
            <label className="slider-row"><span>Y</span><input type="range" min={-100} max={100} value={Math.round(doc.framing.y * 100)} onChange={(e) => patchFraming({ y: Number(e.target.value) / 100 })} /></label>

            <div className="muted tiny" style={{ marginTop: 4 }}>Effects</div>
            <label className="slider-row"><span>Bright</span><input type="range" min={50} max={150} value={Math.round(doc.effects.brightness * 100)} onChange={(e) => patchEffects({ brightness: Number(e.target.value) / 100 })} /></label>
            <label className="slider-row"><span>Contrast</span><input type="range" min={50} max={150} value={Math.round(doc.effects.contrast * 100)} onChange={(e) => patchEffects({ contrast: Number(e.target.value) / 100 })} /></label>
            <label className="slider-row"><span>Sat</span><input type="range" min={0} max={200} value={Math.round(doc.effects.saturation * 100)} onChange={(e) => patchEffects({ saturation: Number(e.target.value) / 100 })} /></label>
          </div>
        </div>

        <div className="tool-actions modal-actions">
          <button type="button" className="btn primary" onClick={exportSelected} disabled={running || !supported || !activeSeg}>{running ? t("export.exporting") : "Export segmen"}</button>
          <button type="button" className="btn ghost" onClick={exportAllSegments} disabled={running || !supported || doc.segments.length < 2}>Export semua segmen</button>
          {blobUrl && <a className="btn ghost" href={blobUrl} download="terrastium-editor.webm">{t("export.again")}</a>}
          <button type="button" className="btn ghost" onClick={close} disabled={running}>{t("export.close")}</button>
        </div>
      </div>
    </div>
  );
}
