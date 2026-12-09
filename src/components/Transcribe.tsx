import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Highlights from "./Highlights";
import type { HighlightClip } from "./Highlights";
import ExportModal from "./ExportModal";
import ExportMultiModal from "./ExportMultiModal";
import EditorModal from "./EditorModal";
import {
  canExtractAudio,
  extractAudioFromVideo,
} from "../lib/extractAudio";
import { synthesizeSpeech } from "../lib/tts";

type Segment = { start: number; end: number; text: string };

type TranscribeResult = {
  text: string;
  word_count: number;
  language: string | null;
  language_probability: number | null;
  vtt: string;
  duration: number;
  segments: Segment[];
};

type Quota = {
  day: string;
  seconds_used: number;
  seconds_limit: number;
  seconds_remaining: number;
  requests: number;
  max_request_seconds: number;
  max_bytes: number;
};

type Source = {
  name: string;
  size: number;
  kind: "audio" | "video";
  url: string;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatVttTime(totalSeconds: number) {
  const safe = Math.max(0, totalSeconds || 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(
    s
  ).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

function extractionErrorKey(message: string) {
  if (message.includes("UNSUPPORTED")) return "transcribe.errorUnsupported";
  if (message.includes("NO_AUDIO") || message.includes("EMPTY_AUDIO")) {
    return "transcribe.errorNoAudio";
  }
  return "transcribe.errorExtract";
}

export default function Transcribe() {
  const { t } = useLanguage();
  const [source, setSource] = React.useState<Source | null>(null);
  const [upload, setUpload] = React.useState<File | null>(null);
  const [duration, setDuration] = React.useState(0);
  const [mediaReady, setMediaReady] = React.useState(false);
  const [extracting, setExtracting] = React.useState(false);
  const [extractPct, setExtractPct] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState<TranscribeResult | null>(null);
  const [resultId, setResultId] = React.useState(0);
  const [quota, setQuota] = React.useState<Quota | null>(null);
  const [copied, setCopied] = React.useState(false);
  const mediaRef = React.useRef<HTMLMediaElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const previewStopRef = React.useRef<number | null>(null);
  const [exportTarget, setExportTarget] = React.useState<HighlightClip | null>(
    null
  );
  const [exportMultiTarget, setExportMultiTarget] = React.useState<
    HighlightClip[] | null
  >(null);
  const [editTarget, setEditTarget] = React.useState<HighlightClip | null>(null);
  const [urlInput, setUrlInput] = React.useState("");
  const [urlBusy, setUrlBusy] = React.useState(false);
  const [ttsBusy, setTtsBusy] = React.useState(false);
  const [ttsUrl, setTtsUrl] = React.useState("");

  const maxRequestSeconds = quota?.max_request_seconds ?? 180;
  const maxBytes = quota?.max_bytes ?? 2 * 1024 * 1024;
  const maxSecondsRef = React.useRef(maxRequestSeconds);
  maxSecondsRef.current = maxRequestSeconds;

  const loadQuota = React.useCallback(async () => {
    try {
      const res = await fetch("/api/quota");
      if (res.ok) setQuota((await res.json()) as Quota);
    } catch {
      // Quota meter is optional; ignore network failures here.
    }
  }, []);

  React.useEffect(() => {
    loadQuota();
  }, [loadQuota]);

  React.useEffect(() => {
    if (!source) return;
    return () => URL.revokeObjectURL(source.url);
  }, [source]);

  React.useEffect(() => {
    if (!source || source.kind !== "video" || !mediaReady) return;
    const controller = new AbortController();
    let cancelled = false;

    setExtracting(true);
    setExtractPct(0);
    setError("");

    extractAudioFromVideo(
      source.url,
      maxSecondsRef.current,
      (pct) => {
        if (!cancelled) setExtractPct(pct);
      },
      controller.signal
    )
      .then(({ blob, mime, duration: extractedDuration }) => {
        if (cancelled) return;
        const ext = mime.includes("mp4")
          ? "m4a"
          : mime.includes("ogg")
            ? "ogg"
            : "webm";
        const base = source.name.replace(/\.[^.]+$/, "");
        setUpload(new File([blob], `${base}.${ext}`, { type: mime }));
        if (extractedDuration > 0) setDuration(extractedDuration);
        setExtractPct(100);
      })
      .catch((err) => {
        if (cancelled) return;
        const message = String(err?.message || err);
        if (message.includes("ABORTED")) return;
        setError(t(extractionErrorKey(message)));
      })
      .finally(() => {
        if (!cancelled) setExtracting(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, mediaReady]);

  function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked) return;

    const kind = picked.type.startsWith("video/")
      ? "video"
      : picked.type.startsWith("audio/")
        ? "audio"
        : null;

    if (!kind) {
      setError(t("transcribe.errorType"));
      return;
    }
    if (kind === "video" && !canExtractAudio()) {
      setError(t("transcribe.errorUnsupported"));
      return;
    }

    setError("");
    setResult(null);
    setExportTarget(null);
    setExportMultiTarget(null);
    setEditTarget(null);
    setDuration(0);
    setExtractPct(0);
    setExtracting(false);
    setMediaReady(false);
    setCopied(false);
    setUpload(kind === "audio" ? picked : null);
    setSource({
      name: picked.name,
      size: picked.size,
      kind,
      url: URL.createObjectURL(picked),
    });
  }

  function reset() {
    setSource(null);
    setUpload(null);
    setDuration(0);
    setMediaReady(false);
    setExtracting(false);
    setExtractPct(0);
    setResult(null);
    setExportTarget(null);
    setExportMultiTarget(null);
    setEditTarget(null);
    setError("");
    setCopied(false);
    if (ttsUrl) URL.revokeObjectURL(ttsUrl);
    setTtsUrl("");
    setTtsBusy(false);
  }

  async function loadFromUrl() {
    const raw = urlInput.trim();
    if (!raw) return;
    let parsed: URL;
    try { parsed = new URL(raw); } catch { setError("URL tidak valid."); return; }
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const isYT = host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be";
    const isTwitch = host.endsWith("twitch.tv");
    const isTikTok = host.endsWith("tiktok.com");
    const directMedia = /\.(mp4|webm|mov|m4v|mp3|wav|m4a|ogg)(\?|#|$)/i.test(parsed.pathname + parsed.search);

    if ((isYT || isTwitch || isTikTok) && !directMedia) {
      if (isYT) {
        setUrlBusy(true);
        setError("");
        setResult(null);
        setExportTarget(null);
        setExportMultiTarget(null);
        setEditTarget(null);
        setDuration(0);
        setMediaReady(false);
        try {
          // 1) Try resolve actual media (best-effort via public Piped instances)
          const r = await fetch(`/api/resolve-media?url=${encodeURIComponent(parsed.toString())}`);
          const resolved = await r.json();
          if (r.ok && resolved?.mediaUrl) {
            const kind: "audio" | "video" = resolved.kind === "audio" ? "audio" : "video";
            const name = (resolved.title || `YouTube ${resolved.videoId || ""}`).trim();
            // Try loading directly; browser will use it if CORS allows
            setSource({ name, size: 0, kind, url: String(resolved.mediaUrl) });
            setError("Media YouTube berhasil di-resolve (best-effort). Jika preview/export gagal karena CORS, gunakan upload file atau link media langsung.");
            setUrlBusy(false);
            return;
          }

          // 2) Fallback: transcript-only from captions
          const res = await fetch(`/api/youtube-transcript?url=${encodeURIComponent(parsed.toString())}`);
          const data = await res.json();
          if (!res.ok) throw new Error(data?.error || "Gagal ambil transcript YouTube");
          const segs = Array.isArray(data.segments) ? data.segments : [];
          const dur = segs.length ? Number(segs[segs.length - 1].end || 0) : 0;
          setDuration(dur);
          setSource({ name: `YouTube ${data.videoId || ""}`.trim(), size: 0, kind: "video", url: "" });
          setResult({
            text: String(data.text || ""),
            word_count: String(data.text || "").trim().split(/\s+/).filter(Boolean).length,
            language: data.language || null,
            language_probability: null,
            vtt: "",
            duration: dur,
            segments: segs.map((s: any) => ({ start: Number(s.start||0), end: Number(s.end||0), text: String(s.text||"") })),
          });
          setResultId((id) => id + 1);
          setError("Transcript YouTube berhasil dimuat dari captions. Untuk export/preview klip, upload file video/audio yang sesuai.");
        } catch (e: any) {
          setError(String(e?.message || e) || "Gagal memproses link YouTube.");
        } finally {
          setUrlBusy(false);
        }
        return;
      }
      setError("Link Twitch/TikTok terdeteksi. Mode zero-budget ini belum bisa download langsung dari platform tersebut. Gunakan link media langsung (.mp4/.webm/.mp3) yang publik, atau upload file.");
      return;
    }

    setUrlBusy(true);
    setError("");
    setResult(null);
    setExportTarget(null);
    setExportMultiTarget(null);
    setEditTarget(null);
    setDuration(0);
    setExtractPct(0);
    setExtracting(false);
    setMediaReady(false);
    setCopied(false);
    setUpload(null);

    try {
      const proxyUrl = `/api/proxy-media?url=${encodeURIComponent(parsed.toString())}`;
      const res = await fetch(proxyUrl);
      if (!res.ok) throw new Error("proxy");
      const blob = await res.blob();
      const contentType = blob.type || "video/mp4";
      const kind: "audio" | "video" = contentType.startsWith("audio/") || /\.(mp3|wav|m4a|ogg)(\?|#|$)/i.test(parsed.pathname) ? "audio" : "video";
      const name = parsed.pathname.split("/").pop() || "media-from-url";
      const file = new File([blob], name, { type: contentType });
      setUpload(kind === "audio" ? file : null);
      setSource({ name, size: blob.size, kind, url: URL.createObjectURL(blob) });
    } catch {
      const ext = parsed.pathname.toLowerCase();
      const kind: "audio" | "video" = /\.(mp3|wav|m4a|ogg)(\?|#|$)/i.test(ext) ? "audio" : "video";
      const name = parsed.pathname.split("/").pop() || "media-url";
      setSource({ name, size: 0, kind, url: parsed.toString() });
      setError("URL dimuat langsung. Jika gagal diputar (CORS), gunakan link media langsung yang mengizinkan CORS atau upload file.");
    } finally {
      setUrlBusy(false);
    }
  }

  function onMediaReady(event: React.SyntheticEvent<HTMLMediaElement>) {
    const mediaDuration = event.currentTarget.duration;
    if (Number.isFinite(mediaDuration) && mediaDuration > 0) {
      setDuration(mediaDuration);
    }
    setMediaReady(true);
  }

  function onTimeUpdate(event: React.SyntheticEvent<HTMLMediaElement>) {
    const stop = previewStopRef.current;
    if (stop !== null && event.currentTarget.currentTime >= stop) {
      event.currentTarget.pause();
      previewStopRef.current = null;
    }
  }

  function previewClip(start: number, end: number) {
    const player = mediaRef.current;
    if (!player) return;
    previewStopRef.current = end;
    player.currentTime = start;
    void player.play();
  }

  async function transcribe() {
    if (!upload || busy || extracting) return;
    if (upload.size > maxBytes) {
      setError(t("transcribe.errorTooBig"));
      return;
    }
    if (duration > maxRequestSeconds) {
      setError(t("transcribe.errorTooLong"));
      return;
    }
    if (duration <= 0) {
      setError(t("transcribe.errorGeneric"));
      return;
    }

    setBusy(true);
    setError("");
    setCopied(false);

    try {
      const res = await fetch(
        `/api/transcribe?duration=${encodeURIComponent(duration.toFixed(2))}`,
        {
          method: "POST",
          headers: {
            "Content-Type": upload.type || "application/octet-stream",
          },
          body: upload,
        }
      );
      const data = await res.json();

      if (!res.ok) {
        if (res.status === 429) setError(t("transcribe.errorQuota"));
        else if (res.status === 413) setError(t("transcribe.errorTooBig"));
        else {
          setError(
            data?.detail || data?.error || t("transcribe.errorGeneric")
          );
        }
        return;
      }

      setResult(data as TranscribeResult);
      setResultId((id) => id + 1);
      setExportTarget(null);
      loadQuota();
    } catch {
      setError(t("transcribe.errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  async function copyTranscript() {
    if (!result?.text) return;
    try {
      await navigator.clipboard.writeText(result.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setError(t("transcribe.errorGeneric"));
    }
  }

  function downloadVtt() {
    if (!result) return;
    const vtt =
      result.vtt ||
      "WEBVTT\n\n" +
        result.segments
          .map(
            (s) =>
              `${formatVttTime(s.start)} --> ${formatVttTime(s.end)}\n${s.text}`
          )
          .join("\n\n");
    const blob = new Blob([vtt], { type: "text/vtt" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "terrastium-transcript.vtt";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function speakTranscript() {
    if (!result?.text || ttsBusy) return;
    setTtsBusy(true);
    setError("");
    try {
      const blob = await synthesizeSpeech(result.text.slice(0, 5000), "athena");
      if (ttsUrl) URL.revokeObjectURL(ttsUrl);
      setTtsUrl(URL.createObjectURL(blob));
    } catch (e: any) {
      setError(String(e?.message || e) || t("transcribe.errorGeneric"));
    } finally {
      setTtsBusy(false);
    }
  }

  const usedPct = quota
    ? Math.min(
        100,
        Math.round((quota.seconds_used / Math.max(1, quota.seconds_limit)) * 100)
      )
    : 0;

  let actionHint = t("transcribe.audioReady");
  if (source?.kind === "video") {
    if (extracting) actionHint = t("transcribe.extracting");
    else if (upload) actionHint = t("transcribe.videoNote");
    else actionHint = t("transcribe.preparing");
  }

  return (
    <section className="tool glass">
      <header className="tool-head">
        <div>
          <h2>{t("transcribe.title")}</h2>
          <p className="muted">{t("transcribe.subtitle")}</p>
        </div>
        <span className="badge">{t("transcribe.badge")}</span>
      </header>

      {quota && (
        <div className="quota">
          <div className="quota-row">
            <span>{t("transcribe.quota")}</span>
            <span className="mono">
              {Math.round(quota.seconds_remaining)}s {t("transcribe.remaining")}
            </span>
          </div>
          <div className="quota-bar" role="progressbar" aria-valuenow={usedPct}>
            <div style={{ width: `${usedPct}%` }} />
          </div>
        </div>
      )}

      {!source && (
        <>
          <button
            type="button"
            className="dropzone"
            onClick={() => inputRef.current?.click()}
          >
            <span className="dropzone-icon">🎧</span>
            <span className="dropzone-title">{t("transcribe.choose")}</span>
            <span className="muted">{t("transcribe.dropHint")}</span>
          </button>

          <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input
              className="trim-input"
              style={{ flex: 1, minWidth: 220 }}
              placeholder="Tempel URL media (mp4/webm/mp3) atau link YouTube/Twitch..."
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
            <button type="button" className="btn ghost" onClick={loadFromUrl} disabled={urlBusy || !urlInput.trim()}>
              {urlBusy ? "Loading..." : "Load URL"}
            </button>
          </div>
          <p className="muted tiny" style={{ marginTop: 6 }}>
            Zero-budget: URL media langsung didukung penuh. Link YouTube/Twitch/TikTok terdeteksi, tapi butuh file/media URL langsung untuk diproses.
          </p>
        </>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="audio/*,video/mp4,video/quicktime,video/webm,video/x-matroska"
        hidden
        onChange={onPick}
      />

      {source && (
        <div className="file-card">
          <div className="file-meta">
            <div>
              <strong>{source.name}</strong>
              <div className="muted mono">
                {(source.size / 1024 / 1024).toFixed(2)} MB
                {duration > 0 && ` · ${formatTime(duration)}`}
                {source.kind === "video" && ` · ${t("transcribe.video")}`}
              </div>
            </div>
            <button type="button" className="btn ghost" onClick={reset}>
              {t("transcribe.reset")}
            </button>
          </div>

          {source.url ? (source.kind === "video" ? (
            <video
              ref={mediaRef as React.RefObject<HTMLVideoElement>}
              src={source.url}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={onMediaReady}
              onTimeUpdate={onTimeUpdate}
              onError={() => setError(t("transcribe.errorAudio"))}
            />
          ) : (
            <audio
              ref={mediaRef as React.RefObject<HTMLAudioElement>}
              src={source.url}
              controls
              preload="metadata"
              onLoadedMetadata={onMediaReady}
              onTimeUpdate={onTimeUpdate}
              onError={() => setError(t("transcribe.errorAudio"))}
            />
          )) : (
            <p className="muted tiny">Transcript-only mode (tanpa media). Upload file video/audio untuk preview & export.</p>
          )}

          {source.kind === "video" && extracting && (
            <div className="extract">
              <div className="quota-row">
                <span>{t("transcribe.extracting")}</span>
                <span className="mono">{Math.round(extractPct)}%</span>
              </div>
              <div className="quota-bar">
                <div style={{ width: `${Math.max(2, extractPct)}%` }} />
              </div>
              <span className="muted tiny">
                {t("transcribe.extractingHint")}
              </span>
            </div>
          )}

          <div className="tool-actions">
            <button
              type="button"
              className="btn primary"
              onClick={transcribe}
              disabled={busy || extracting || !upload || duration <= 0}
            >
              {busy ? t("transcribe.processing") : t("transcribe.start")}
            </button>
            <span className="muted">{actionHint}</span>
          </div>
        </div>
      )}

      {error && <p className="status error">{error}</p>}

      {busy && (
        <div className="status">
          <span className="spinner" /> {t("transcribe.processingHint")}
        </div>
      )}

      {result && (
        <div className="result">
          <div className="result-head">
            <div>
              <h3>{t("transcribe.transcript")}</h3>
              <span className="muted mono">
                {result.word_count} {t("transcribe.words")}
                {result.language ? ` · ${result.language}` : ""}
              </span>
            </div>
            <div className="tool-actions">
              <button
                type="button"
                className="btn ghost"
                onClick={speakTranscript}
                disabled={ttsBusy || !result.text}
              >
                {ttsBusy ? t("transcribe.speaking") : t("transcribe.speak")}
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={copyTranscript}
              >
                {copied ? t("transcribe.copied") : t("transcribe.copy")}
              </button>
              <button type="button" className="btn ghost" onClick={downloadVtt}>
                {t("transcribe.download")}
              </button>
            </div>
          </div>

          {result.text ? (
            <p className="transcript">{result.text}</p>
          ) : (
            <p className="muted">{t("transcribe.noSpeech")}</p>
          )}

          {ttsUrl && (
            <audio controls autoPlay src={ttsUrl} style={{ width: "100%", marginTop: 8 }} />
          )}

          {result.segments.length > 0 && (
            <>
              <h4>{t("transcribe.segments")}</h4>
              <ul className="segments">
                {result.segments.map((seg, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className="segment"
                      onClick={() => {
                        const player = mediaRef.current;
                        if (!player) return;
                        previewStopRef.current = null;
                        player.currentTime = seg.start;
                        void player.play();
                      }}
                    >
                      <span className="mono time">{formatTime(seg.start)}</span>
                      <span>{seg.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {result.segments.length > 0 && (
            <Highlights
              key={resultId}
              segments={result.segments}
              duration={result.duration}
              language={result.language}
              onPreview={previewClip}
              onExport={source?.url ? (clip) => setExportTarget(clip) : undefined}
              onExportMulti={source?.url ? (clips) => setExportMultiTarget(clips) : undefined}
              onEdit={source?.url ? (clip) => setEditTarget(clip) : undefined}
            />
          )}
        </div>
      )}

      {exportTarget && source && (
        <ExportModal
          clip={exportTarget}
          sourceUrl={source.url}
          kind={source.kind}
          segments={result?.segments ?? []}
          onClose={() => setExportTarget(null)}
        />
      )}
      {exportMultiTarget && source && (
        <ExportMultiModal
          clips={exportMultiTarget}
          sourceUrl={source.url}
          kind={source.kind}
          segments={result?.segments ?? []}
          onClose={() => setExportMultiTarget(null)}
        />
      )}
      {editTarget && source && (
        <EditorModal
          clip={editTarget}
          sourceUrl={source.url}
          kind={source.kind}
          segments={result?.segments ?? []}
          onClose={() => setEditTarget(null)}
        />
      )}

      <p className="muted tiny">{t("transcribe.privacy")}</p>
    </section>
  );
}
