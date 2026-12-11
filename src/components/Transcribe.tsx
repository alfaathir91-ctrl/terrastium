import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Highlights from "./Highlights";
import type { HighlightClip } from "./Highlights";
import ExportModal from "./ExportModal";
import ExportMultiModal from "./ExportMultiModal";
import EditorModal from "./EditorModal";
import YouTubePlayer from "./YouTubePlayer";
import type { YouTubeHandle } from "./YouTubePlayer";
import Icon from "./Icon";
import {
  canExtractAudio,
  extractAudioFromVideo,
} from "../lib/extractAudio";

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
  highlight_limit: number;
  highlight_remaining: number;
};

type Source = {
  name: string;
  size: number;
  kind: "audio" | "video" | "youtube";
  url: string;
  youtubeId?: string;
  poster?: string;
  author?: string | null;
  audioUrl?: string;
  transcriptSource?: string;
  youtubeUrl?: string;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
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
  const autoRunRef = React.useRef<File | null>(null);
  const hasResultRef = React.useRef(false);
  const ytRef = React.useRef<YouTubeHandle | null>(null);
  const ytWrapRef = React.useRef<HTMLDivElement | null>(null);
  const attachRef = React.useRef<HTMLInputElement | null>(null);
  const ytRetryRef = React.useRef(0);

  hasResultRef.current = !!result;

  // YouTube stream URLs are signed to one egress IP. Resolve a fresh one and
  // probe it before use; a 403 just means try again with a new signature.
  async function resolveYouTubeMedia(rawUrl: string, attempts = 4) {
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const mr = await fetch(
          `/api/youtube-media?url=${encodeURIComponent(rawUrl)}&try=${attempt}`
        );
        if (!mr.ok) continue;
        const md = await mr.json();
        if (!md?.ok || !md?.proxyUrl) continue;
        const probe = await fetch(String(md.proxyUrl), {
          headers: { Range: "bytes=0-0" },
        });
        if (probe.ok || probe.status === 206) {
          probe.body?.cancel().catch(() => undefined);
          return md;
        }
        probe.body?.cancel().catch(() => undefined);
      } catch {
        // try again
      }
    }
    return null;
  }

  const maxRequestSeconds = quota?.max_request_seconds ?? 300;
  const maxBytes = quota?.max_bytes ?? 5 * 1024 * 1024;
  const maxMb = Math.round((maxBytes / 1024 / 1024) * 10) / 10;
  const maxMin = Math.round((maxRequestSeconds / 60) * 10) / 10;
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
    if (!source?.url) return;
    return () => URL.revokeObjectURL(source.url);
  }, [source]);

  React.useEffect(() => {
    if (!source || source.kind !== "video" || !mediaReady) return;
    // A YouTube transcript already exists: the attached file is only the export
    // source, so there is no need to re-extract or re-transcribe it.
    if (hasResultRef.current) return;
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

    const ext = picked.name.split(".").pop()?.toLowerCase() || "";
    const kind = picked.type.startsWith("video/")
      ? "video"
      : picked.type.startsWith("audio/")
        ? "audio"
        : ["mp4", "mov", "m4v", "webm", "mkv"].includes(ext)
          ? "video"
          : ["mp3", "wav", "m4a", "ogg", "aac", "flac"].includes(ext)
            ? "audio"
            : null;

    if (!kind) {
      setError(t("transcribe.errorType"));
      return;
    }

    // When a YouTube transcript is already loaded, the picked file only becomes
    // the export source. Keep the clips and timestamps intact.
    const keepTranscript = hasResultRef.current;
    if (kind === "video" && !keepTranscript && !canExtractAudio()) {
      setError(t("transcribe.errorUnsupported"));
      return;
    }

    setError("");
    if (!keepTranscript) {
      setResult(null);
      setExportTarget(null);
      setExportMultiTarget(null);
      setEditTarget(null);
      setDuration(0);
      setExtractPct(0);
      setExtracting(false);
      autoRunRef.current = null;
    }
    setMediaReady(false);
    setUpload(kind === "audio" && !keepTranscript ? picked : null);
    setSource({
      name: picked.name,
      size: picked.size,
      kind,
      url: URL.createObjectURL(picked),
    });
  }

  function reset() {
    autoRunRef.current = null;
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
  }

  async function loadFromUrl() {
    const raw = urlInput.trim();
    if (!raw) return;
    let parsed: URL;
    try { parsed = new URL(raw); } catch { setError(t("transcribe.errorUrlInvalid")); return; }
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
        setUpload(null);
        autoRunRef.current = null;
        try {
          // Resolve media first: needed for URL-only export and for the
          // Whisper fallback when YouTube publishes no captions.
          ytRetryRef.current = 0;
          const media = await resolveYouTubeMedia(parsed.toString());

          let data = await (await fetch(
            `/api/youtube-transcript?url=${encodeURIComponent(parsed.toString())}`
          )).json();

          if (!Array.isArray(data.segments) || !data.segments.length) {
            // No caption track: download the audio through the same-origin
            // proxy and run Workers AI Whisper on it (same free daily quota).
            const audioProxy = media?.audioProxyUrl || media?.proxyUrl;
            if (!audioProxy) {
              // No captions and no playable stream: YouTube blocked this IP.
              throw new Error(t("transcribe.errorYoutubeBlocked"));
            }
            const ar = await fetch(String(audioProxy));
            if (!ar.ok) throw new Error(t("transcribe.errorYoutube"));
            let blob = await ar.blob();
            const maxBytes = 5 * 1024 * 1024;
            if (blob.size > maxBytes) blob = blob.slice(0, maxBytes);
            const seconds = Math.min(
              300,
              Math.max(1, Number(media?.duration) || 300)
            );
            const wr = await fetch(
              `/api/transcribe?duration=${seconds.toFixed(1)}`,
              {
                method: "POST",
                headers: { "Content-Type": blob.type || "audio/mp4" },
                body: blob,
              }
            );
            const wd = await wr.json();
            if (!wr.ok || !Array.isArray(wd.segments) || !wd.segments.length) {
              throw new Error(wd?.error || t("transcribe.errorYoutube"));
            }
            data = {
              ...wd,
              videoId: wd.videoId || media.videoId,
              source: "whisper",
            };
          }
          const segs = Array.isArray(data.segments) ? data.segments : [];
          if (!segs.length) throw new Error(t("transcribe.errorYoutube"));

          const id = String(data.videoId || media?.videoId || "");
          const lastEnd = Number(segs[segs.length - 1]?.end || 0);
          const dur =
            Number(data.duration) > 0
              ? Number(data.duration)
              : Number(media?.duration) > 0
                ? Number(media.duration)
                : lastEnd;
          const name = String(data.title || `YouTube ${id}`).trim();
          const poster =
            data.thumbnail ||
            (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : undefined);

          setDuration(dur);
          setSource({
            name,
            size: 0,
            kind: media ? "video" : "youtube",
            url: media ? String(media.proxyUrl) : "",
            youtubeId: id,
            poster,
            author: data.author || null,
            audioUrl: media?.audioProxyUrl ? String(media.audioProxyUrl) : undefined,
            transcriptSource:
              data.source === "whisper"
                ? t("transcribe.whisperSource")
                : t("transcribe.captionSource"),
            youtubeUrl: parsed.toString(),
          });
          setResult({
            text: String(data.text || ""),
            word_count: String(data.text || "").trim().split(/\s+/).filter(Boolean).length,
            language: data.language || null,
            language_probability: null,
            vtt: "",
            duration: dur,
            segments: segs.map((s: any) => ({
              start: Number(s.start || 0),
              end: Number(s.end || 0),
              text: String(s.text || ""),
            })),
          });
          setResultId((value) => value + 1);
        } catch (e: any) {
          const message = String(e?.message || e);
          setError(
            /LOGIN_REQUIRED|unplayable|403|blocked/i.test(message)
              ? t("transcribe.errorYoutubeBlocked")
              : message || t("transcribe.errorYoutube")
          );
        } finally {
          setUrlBusy(false);
        }
        return;
      }
      setError(t("transcribe.errorPlatform"));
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
    autoRunRef.current = null;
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
      setError(t("transcribe.errorUrlLoaded"));
    } finally {
      setUrlBusy(false);
    }
  }

  function onMediaError() {
    if (
      source?.youtubeUrl &&
      source.youtubeId &&
      ytRetryRef.current < 3
    ) {
      ytRetryRef.current += 1;
      void resolveYouTubeMedia(source.youtubeUrl).then((fresh) => {
        if (fresh) {
          setSource((prev) =>
            prev
              ? {
                  ...prev,
                  url: String(fresh.proxyUrl),
                  audioUrl: fresh.audioProxyUrl
                    ? String(fresh.audioProxyUrl)
                    : undefined,
                }
              : prev
          );
          setError("");
          return;
        }
        setError(t("transcribe.errorAudio"));
      });
      return;
    }
    setError(t("transcribe.errorAudio"));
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
    if (source?.kind === "youtube") {
      const wrap = ytWrapRef.current;
      if (wrap) {
        const rect = wrap.getBoundingClientRect();
        if (rect.top < 0 || rect.bottom > window.innerHeight) {
          wrap.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
      ytRef.current?.playRange(start, end);
      return;
    }
    const player = mediaRef.current;
    if (!player) return;
    previewStopRef.current = end;
    player.currentTime = start;
    void player.play();
  }

  async function transcribe() {
    if (!upload || busy || extracting) return;
    if (upload.size > maxBytes) {
      setError(t("transcribe.errorTooBig", { maxMb }));
      return;
    }
    if (duration > maxRequestSeconds) {
      setError(t("transcribe.errorTooLong", { maxMin }));
      return;
    }
    if (duration <= 0) {
      setError(t("transcribe.errorGeneric"));
      return;
    }

    setBusy(true);
    setError("");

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
        else if (res.status === 413) setError(t("transcribe.errorTooBig", { maxMb }));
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

  React.useEffect(() => {
    if (!upload || busy || extracting || result || duration <= 0) return;
    if (autoRunRef.current === upload) return;
    autoRunRef.current = upload;
    void transcribe();
    // Auto-run once per uploaded file so the dashboard goes straight to clips.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upload, busy, extracting, duration, result]);

  const usedPct = quota
    ? Math.min(
        100,
        Math.round((quota.seconds_used / Math.max(1, quota.seconds_limit)) * 100)
      )
    : 0;

  let actionHint = t("transcribe.audioReady");
  if (source?.kind === "video") {
    if (extracting) actionHint = t("transcribe.extracting");
    else if (upload) actionHint = t("transcribe.videoNote", { maxMin });
    else actionHint = t("transcribe.preparing");
  }

  return (
    <section className="tool glass studio-panel">
      <span className="panel-aurora" aria-hidden="true" />

      <header className="tool-head">
        <div className="tool-title">
          <span className="tool-icon">
            <Icon name="wand" size={21} />
          </span>
          <div>
            <span className="eyebrow">{t("transcribe.kicker")}</span>
            <h2>{t("transcribe.title")}</h2>
            <p className="muted">{t("transcribe.subtitle")}</p>
          </div>
        </div>
        <span className="badge">
          <span className="status-dot" />
          {t("transcribe.badge")}
        </span>
      </header>

      {quota && (
        <div className="quota">
          <div className="quota-row">
            <span className="quota-label">
              <Icon name="waveform" size={15} />
              {t("transcribe.quota")}
            </span>
            <span className="mono">
              {Math.round(quota.seconds_remaining)}s {t("transcribe.remaining")}
            </span>
          </div>
          <div className="quota-bar" role="progressbar" aria-valuenow={usedPct}>
            <div style={{ width: `${usedPct}%` }} />
          </div>
          <div className="quota-foot">
            <span>
              {quota.highlight_remaining} {t("highlights.quota")}
            </span>
            <span>
              {t("transcribe.limit")} {Math.round(quota.seconds_limit)}s
            </span>
          </div>
        </div>
      )}

      {!source && (
        <div className="upload-grid">
          <div className="upload-main">
            <button
              type="button"
              className="dropzone"
              onClick={() => inputRef.current?.click()}
            >
              <span className="dropzone-orbit" aria-hidden="true">
                <span className="dropzone-icon">
                  <Icon name="upload" size={24} />
                </span>
              </span>
              <span className="dropzone-title">{t("transcribe.choose")}</span>
              <span className="muted dropzone-hint">
                {t("transcribe.dropHint", { maxMb, maxMin })}
              </span>
              <span className="dropzone-cta">
                {t("transcribe.browse")}
                <Icon name="arrow" size={15} />
              </span>
            </button>

            <div className="url-row">
              <span className="url-icon">
                <Icon name="globe" size={16} />
              </span>
              <input
                className="trim-input"
                placeholder={t("transcribe.urlPlaceholder")}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                aria-label={t("transcribe.urlPlaceholder")}
              />
              <button
                type="button"
                className="btn ghost"
                onClick={loadFromUrl}
                disabled={urlBusy || !urlInput.trim()}
              >
                {urlBusy ? t("transcribe.urlLoading") : t("transcribe.urlLoad")}
              </button>
            </div>
            <p className="muted tiny url-note">{t("transcribe.urlNote")}</p>
          </div>

          <aside className="upload-aside">
            <span className="eyebrow">{t("transcribe.nextTitle")}</span>
            <ol className="mini-flow">
              <li>
                <span className="mini-flow-num">01</span>
                <span>{t("transcribe.next1")}</span>
              </li>
              <li>
                <span className="mini-flow-num">02</span>
                <span>{t("transcribe.next2")}</span>
              </li>
              <li>
                <span className="mini-flow-num">03</span>
                <span>{t("transcribe.next3")}</span>
              </li>
            </ol>
            <div className="privacy-note">
              <Icon name="shield" size={16} />
              <p>{t("transcribe.privacy")}</p>
            </div>
          </aside>
        </div>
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
            <div className="file-title">
              <span className="file-icon">
                <Icon
                  name={
                    source.kind === "video"
                      ? "film"
                      : source.kind === "youtube"
                        ? "youtube"
                        : "waveform"
                  }
                  size={18}
                />
              </span>
              <div>
                <strong>{source.name}</strong>
                <div className="muted mono">
                  {source.youtubeId
                    ? `YouTube${source.author ? ` · ${source.author}` : ""}${
                        source.transcriptSource ? ` · ${source.transcriptSource}` : ""
                      }`
                    : `${(source.size / 1024 / 1024).toFixed(2)} MB`}
                  {duration > 0 && ` · ${formatTime(duration)}`}
                  {source.kind === "video" && ` · ${t("transcribe.video")}`}
                </div>
              </div>
            </div>
            <button type="button" className="btn ghost" onClick={reset}>
              <Icon name="close" size={14} />
              {t("transcribe.reset")}
            </button>
          </div>

          {source.kind === "youtube" && source.youtubeId ? (
            <div ref={ytWrapRef}>
              <YouTubePlayer
                ref={ytRef}
                videoId={source.youtubeId}
                title={source.name}
                poster={source.poster}
                onReady={(value) => {
                  if (value > 0) {
                    setDuration((current) => Math.max(current, value));
                  }
                }}
              />
            </div>
          ) : source.url ? (
            source.kind === "video" ? (
              <video
                ref={mediaRef as React.RefObject<HTMLVideoElement>}
                src={source.url}
                controls
                playsInline
                preload="metadata"
                onLoadedMetadata={onMediaReady}
                onTimeUpdate={onTimeUpdate}
                onError={onMediaError}
              />
            ) : (
              <audio
                ref={mediaRef as React.RefObject<HTMLAudioElement>}
                src={source.url}
                controls
                preload="metadata"
                onLoadedMetadata={onMediaReady}
                onTimeUpdate={onTimeUpdate}
                onError={onMediaError}
              />
            )
          ) : (
            <p className="muted tiny">{t("transcribe.transcriptOnly")}</p>
          )}

          {source.kind === "youtube" && result && (
            <div className="yt-attach">
              <div className="yt-attach-copy">
                <strong>{t("transcribe.ytExportTitle")}</strong>
                <span className="muted tiny">{t("transcribe.ytExportHint")}</span>
              </div>
              <button
                type="button"
                className="btn primary"
                onClick={() => attachRef.current?.click()}
              >
                <Icon name="upload" size={15} />
                {t("transcribe.ytAttach")}
              </button>
              <input
                ref={attachRef}
                type="file"
                accept="video/*,audio/*"
                hidden
                onChange={onPick}
              />
            </div>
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

          {(!result || !!error) && !busy && (
            <div className="tool-actions file-actions">
              <button
                type="button"
                className="btn primary"
                onClick={transcribe}
                disabled={extracting || !upload || duration <= 0}
              >
                {t("transcribe.start")}
                <Icon name="sparkles" size={16} />
              </button>
              <span className="muted">{actionHint}</span>
            </div>
          )}
        </div>
      )}

      {error && <p className="status error">{error}</p>}

      {busy && !result && (
        <div className="processing-card" role="status">
          <span className="spinner" />
          <div>
            <strong>{t("transcribe.processing")}</strong>
            <span className="muted">{t("transcribe.processingHint")}</span>
          </div>
          <span className="processing-bars" aria-hidden="true">
            {Array.from({ length: 9 }).map((_, i) => (
              <i key={i} style={{ "--i": i } as React.CSSProperties} />
            ))}
          </span>
        </div>
      )}

      {result && (
        <div className="result">
          {result.segments.length === 0 ? (
            <p className="muted">{t("transcribe.noSpeech")}</p>
          ) : (
            <Highlights
              key={resultId}
              segments={result.segments}
              duration={result.duration}
              language={result.language}
              highlightRemaining={quota?.highlight_remaining ?? null}
              autoRun
              onPreview={previewClip}
              onExport={source?.url ? (clip) => setExportTarget(clip) : undefined}
              onExportMulti={source?.url ? (clips) => setExportMultiTarget(clips) : undefined}
              onEdit={source?.url ? (clip) => setEditTarget(clip) : undefined}
            />
          )}
        </div>
      )}

      {exportTarget && source && source.kind !== "youtube" && (
        <ExportModal
          clip={exportTarget}
          sourceUrl={source.url}
          audioUrl={source.audioUrl}
          kind={source.kind}
          segments={result?.segments ?? []}
          onClose={() => setExportTarget(null)}
        />
      )}
      {exportMultiTarget && source && source.kind !== "youtube" && (
        <ExportMultiModal
          clips={exportMultiTarget}
          sourceUrl={source.url}
          audioUrl={source.audioUrl}
          kind={source.kind}
          segments={result?.segments ?? []}
          onClose={() => setExportMultiTarget(null)}
        />
      )}
      {editTarget && source && source.kind !== "youtube" && (
        <EditorModal
          clip={editTarget}
          sourceUrl={source.url}
          audioUrl={source.audioUrl}
          kind={source.kind}
          segments={result?.segments ?? []}
          onClose={() => setEditTarget(null)}
        />
      )}

      {source && (
        <p className="muted tiny studio-footnote">{t("transcribe.privacy")}</p>
      )}
    </section>
  );
}
