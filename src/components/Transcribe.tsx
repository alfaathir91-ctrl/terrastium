import React from "react";
import { useLanguage } from "../hooks/useLanguage";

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

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function Transcribe() {
  const { t } = useLanguage();
  const [file, setFile] = React.useState<File | null>(null);
  const [audioUrl, setAudioUrl] = React.useState("");
  const [duration, setDuration] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState<TranscribeResult | null>(null);
  const [quota, setQuota] = React.useState<Quota | null>(null);
  const [copied, setCopied] = React.useState(false);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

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
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked) return;
    setError("");
    setResult(null);
    setDuration(0);
    setFile(picked);
    setAudioUrl(URL.createObjectURL(picked));
  }

  function reset() {
    setFile(null);
    setAudioUrl("");
    setDuration(0);
    setResult(null);
    setError("");
    setCopied(false);
  }

  async function transcribe() {
    if (!file || busy) return;
    if (file.size > (quota?.max_bytes ?? 2 * 1024 * 1024)) {
      setError(t("transcribe.errorTooBig"));
      return;
    }
    if (duration > (quota?.max_request_seconds ?? 180)) {
      setError(t("transcribe.errorTooLong"));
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
            "Content-Type": file.type || "application/octet-stream",
          },
          body: file,
        }
      );
      const data = await res.json();

      if (!res.ok) {
        if (res.status === 429) setError(t("transcribe.errorQuota"));
        else if (res.status === 413) setError(t("transcribe.errorTooBig"));
        else setError(data?.detail || data?.error || t("transcribe.errorGeneric"));
        return;
      }

      setResult(data as TranscribeResult);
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

  const usedPct = quota
    ? Math.min(
        100,
        Math.round((quota.seconds_used / Math.max(1, quota.seconds_limit)) * 100)
      )
    : 0;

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

      {!file && (
        <button
          type="button"
          className="dropzone"
          onClick={() => inputRef.current?.click()}
        >
          <span className="dropzone-icon">🎧</span>
          <span className="dropzone-title">{t("transcribe.choose")}</span>
          <span className="muted">{t("transcribe.dropHint")}</span>
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.webm"
        hidden
        onChange={onPick}
      />

      {file && (
        <div className="file-card">
          <div className="file-meta">
            <div>
              <strong>{file.name}</strong>
              <div className="muted mono">
                {(file.size / 1024 / 1024).toFixed(2)} MB
                {duration > 0 && ` · ${formatTime(duration)}`}
              </div>
            </div>
            <button type="button" className="btn ghost" onClick={reset}>
              {t("transcribe.reset")}
            </button>
          </div>

          <audio
            ref={audioRef}
            src={audioUrl}
            controls
            preload="metadata"
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d)) setDuration(d);
            }}
            onError={() => setError(t("transcribe.errorAudio"))}
          />

          <div className="tool-actions">
            <button
              type="button"
              className="btn primary"
              onClick={transcribe}
              disabled={busy || duration <= 0}
            >
              {busy ? t("transcribe.processing") : t("transcribe.start")}
            </button>
            <span className="muted">{t("transcribe.audioOnly")}</span>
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
              <button type="button" className="btn ghost" onClick={copyTranscript}>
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
                        if (!audioRef.current) return;
                        audioRef.current.currentTime = seg.start;
                        void audioRef.current.play();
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
        </div>
      )}

      <p className="muted tiny">{t("transcribe.privacy")}</p>
    </section>
  );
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
