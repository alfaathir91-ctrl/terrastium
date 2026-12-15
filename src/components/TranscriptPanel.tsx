import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";

type Segment = { start: number; end: number; text: string };

type Props = {
  text: string;
  segments: Segment[];
  duration: number;
  language: string | null;
  wordCount: number;
  canPreview: boolean;
  onPreview: (start: number, end: number) => void;
  onGoImport: () => void;
  onContinue: () => void;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function downloadText(name: string, text: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function TranscriptPanel({
  text,
  segments,
  duration,
  language,
  wordCount,
  canPreview,
  onPreview,
  onGoImport,
  onContinue,
}: Props) {
  const { t } = useLanguage();
  const [copied, setCopied] = React.useState(false);
  const copiedTimer = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  async function copyTranscript() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      downloadText("terrastium-transcript.txt", text);
    }
  }

  return (
    <div className="transcript-layout">
      <section className="transcript-card">
        <header className="transcript-head">
          <div>
            <span className="overview-label">{t("studio.transcript.label")}</span>
            <p className="muted tiny">
              {t("studio.transcript.meta", {
                count: segments.length,
                words: wordCount,
                duration: formatTime(duration),
              })}
            </p>
          </div>
          <div className="transcript-actions">
            <button
              type="button"
              className="btn btn-glass"
              onClick={copyTranscript}
              disabled={!segments.length}
            >
              <Icon name={copied ? "check" : "captions"} size={15} />
              {copied
                ? t("studio.transcript.copied")
                : t("studio.transcript.copy")}
            </button>
            <button
              type="button"
              className="btn btn-glass"
              onClick={() =>
                downloadText("terrastium-transcript.txt", text)
              }
              disabled={!segments.length}
            >
              <Icon name="download" size={15} />
              {t("studio.transcript.download")}
            </button>
          </div>
        </header>

        {segments.length ? (
          <div className="transcript-body">
            {segments.map((segment, index) => (
              <button
                type="button"
                className="transcript-segment"
                key={`${segment.start}-${index}`}
                onClick={() => onPreview(segment.start, segment.end)}
                disabled={!canPreview}
                title={
                  canPreview
                    ? t("studio.transcript.playSegment")
                    : t("studio.transcript.previewUnavailable")
                }
              >
                <span className="transcript-time mono">
                  {formatTime(segment.start)}
                </span>
                <span className="transcript-text">{segment.text}</span>
                {canPreview && (
                  <span className="transcript-play" aria-hidden="true">
                    <Icon name="play" size={12} />
                  </span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <div className="transcript-empty">
            <p className="muted">{t("transcribe.noSpeech")}</p>
            <button type="button" className="btn btn-glass" onClick={onGoImport}>
              {t("studio.transcript.goImport")}
              <Icon name="arrow" size={14} />
            </button>
          </div>
        )}
      </section>

      <aside className="transcript-aside">
        <span className="overview-label">{t("studio.transcript.details")}</span>
        <dl className="transcript-facts">
          <div>
            <dt>{t("studio.transcript.factLanguage")}</dt>
            <dd className="mono">{language ? language.toUpperCase() : "—"}</dd>
          </div>
          <div>
            <dt>{t("studio.transcript.factDuration")}</dt>
            <dd className="mono">{formatTime(duration)}</dd>
          </div>
          <div>
            <dt>{t("studio.transcript.factWords")}</dt>
            <dd className="mono">{wordCount}</dd>
          </div>
          <div>
            <dt>{t("studio.transcript.factSegments")}</dt>
            <dd className="mono">{segments.length}</dd>
          </div>
        </dl>
        <p className="muted tiny transcript-hint">
          {t("studio.transcript.hint")}
        </p>
        <button
          type="button"
          className="btn btn-primary transcript-next"
          onClick={onContinue}
          disabled={!segments.length}
        >
          {t("studio.transcript.continue")}
          <Icon name="arrow" size={15} />
        </button>
      </aside>
    </div>
  );
}
