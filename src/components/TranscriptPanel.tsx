import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";
import { segmentsToSrt } from "../lib/transcriptExport";

type Segment = { start: number; end: number; text: string };

type Props = {
  text: string;
  vtt?: string;
  currentTime?: number;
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

function renderMatch(text: string, needle: string) {
  if (!needle) return text;
  const lower = text.toLowerCase();
  const parts: React.ReactNode[] = [];
  let i = 0;
  while (i < text.length) {
    const at = lower.indexOf(needle, i);
    if (at === -1) {
      parts.push(text.slice(i));
      break;
    }
    if (at > i) parts.push(text.slice(i, at));
    parts.push(<mark key={at}>{text.slice(at, at + needle.length)}</mark>);
    i = at + needle.length;
  }
  return parts;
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
  vtt,
  currentTime = 0,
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
  const [query, setQuery] = React.useState("");
  const needle = query.trim().toLowerCase();
  const visibleSegments = needle
    ? segments.filter((segment) =>
        segment.text.toLowerCase().includes(needle)
      )
    : segments;
  const [copied, setCopied] = React.useState(false);
  const copiedTimer = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  const segmentRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const lastActiveRef = React.useRef(-1);
  const searchRef = React.useRef<HTMLInputElement | null>(null);

  // "/" focuses the search field; Escape clears it and leaves the field.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === "Escape" && target === searchRef.current) {
        setQuery("");
        searchRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Keep the currently playing segment in view while previewing.
  React.useEffect(() => {
    const needleNow = query.trim().toLowerCase();
    const list = needleNow
      ? segments.filter((s) => s.text.toLowerCase().includes(needleNow))
      : segments;
    const idx = list.findIndex(
      (s) => currentTime >= s.start && currentTime < s.end
    );
    if (idx < 0 || idx === lastActiveRef.current) return;
    lastActiveRef.current = idx;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    segmentRefs.current[idx]?.scrollIntoView({
      block: "nearest",
      behavior: reduced ? "auto" : "smooth",
    });
  }, [currentTime, segments, query]);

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
            <button
              type="button"
              className="btn btn-glass"
              onClick={() =>
                downloadText("terrastium-transcript.srt", segmentsToSrt(segments))
              }
              disabled={!segments.length}
            >
              <Icon name="download" size={15} />
              {t("studio.transcript.downloadSrt")}
            </button>
            <button
              type="button"
              className="btn btn-glass"
              onClick={() => downloadText("terrastium-transcript.vtt", vtt || "")}
              disabled={!segments.length || !vtt}
            >
              <Icon name="download" size={15} />
              {t("studio.transcript.downloadVtt")}
            </button>
          </div>
        </header>

        {segments.length > 0 && (
          <div className="transcript-search">
            <input
              ref={searchRef}
              className="trim-input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("studio.transcript.searchPlaceholder")}
              aria-label={t("studio.transcript.searchPlaceholder")}
            />
            {needle && (
              <span className="muted tiny" role="status">
                {t("studio.transcript.searchResults", {
                  count: visibleSegments.length,
                })}
              </span>
            )}
          </div>
        )}

        {segments.length ? (
          <div className="transcript-body">
            {!visibleSegments.length && (
              <p className="muted tiny transcript-no-results">
                {t("studio.transcript.searchEmpty")}
              </p>
            )}
            {visibleSegments.map((segment, index) => (
              <button
                type="button"
                ref={(el) => {
                  segmentRefs.current[index] = el;
                }}
                className={`transcript-segment${
                  currentTime >= segment.start && currentTime < segment.end
                    ? " is-active"
                    : ""
                }`}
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
                <span className="transcript-text">
                  {renderMatch(segment.text, needle)}
                </span>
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
