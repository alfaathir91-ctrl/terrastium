import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import type { Segment } from "../lib/editor";

type Props = {
  clipStart: number;
  clipEnd: number;
  segments: Segment[];
  selectedId: string;
  playhead: number;
  disabled?: boolean;
  onSelect: (id: string) => void;
  onSeek: (time: number) => void;
  onChange: (segments: Segment[]) => void;
};

const MIN_SEGMENT = 0.2;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function snap(value: number) {
  return Math.round(value * 10) / 10;
}

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function ClipTimeline({
  clipStart,
  clipEnd,
  segments,
  selectedId,
  playhead,
  disabled = false,
  onSelect,
  onSeek,
  onChange,
}: Props) {
  const { t } = useLanguage();
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const cleanupRef = React.useRef<(() => void) | null>(null);
  const [draft, setDraft] = React.useState<Segment[] | null>(null);

  React.useEffect(() => () => cleanupRef.current?.(), []);

  const view = draft ?? segments;
  const duration = Math.max(0.1, clipEnd - clipStart);
  const position = (time: number) =>
    clamp(((time - clipStart) / duration) * 100, 0, 100);

  const step =
    duration <= 8 ? 1 : duration <= 20 ? 2 : duration <= 45 ? 5 : duration <= 120 ? 10 : 15;
  const ticks: number[] = [];
  for (
    let tick = Math.ceil((clipStart + 0.001) / step) * step;
    tick < clipEnd - 0.001;
    tick += step
  ) {
    ticks.push(tick);
  }

  const timeAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return clipStart;
    return snap(
      clamp(
        clipStart + ((clientX - rect.left) / rect.width) * duration,
        clipStart,
        clipEnd
      )
    );
  };

  const listen = (
    move: (event: PointerEvent) => void,
    finish: () => void
  ) => {
    cleanupRef.current?.();
    const onMove = (event: PointerEvent) => {
      event.preventDefault();
      move(event);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      cleanupRef.current = null;
    };
    const onUp = () => {
      cleanup();
      finish();
    };
    cleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const beginScrub = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".timeline-handle")) return;
    event.preventDefault();
    onSeek(timeAt(event.clientX));
    listen((moveEvent) => onSeek(timeAt(moveEvent.clientX)), () => {});
  };

  const beginDrag = (
    event: React.PointerEvent<HTMLButtonElement>,
    index: number,
    edge: "start" | "end"
  ) => {
    if (disabled) return;
    event.preventDefault();
    event.stopPropagation();
    const base = segments.map((segment) => ({ ...segment }));
    const segment = base[index];
    if (!segment) return;
    const previous = base[index - 1];
    const next = base[index + 1];
    let latest = { ...segment };

    setDraft(base);
    onSelect(segment.id);
    onSeek(edge === "start" ? segment.start : segment.end);

    listen(
      (moveEvent) => {
        const time = timeAt(moveEvent.clientX);
        if (edge === "start") {
          const lower = previous ? previous.end : clipStart;
          const upper = Math.max(lower, segment.end - MIN_SEGMENT);
          latest = {
            ...latest,
            start: snap(clamp(time, Math.min(lower, upper), upper)),
          };
          onSeek(latest.start);
        } else {
          const lower = segment.start + MIN_SEGMENT;
          const upper = Math.max(lower, next ? next.start : clipEnd);
          latest = {
            ...latest,
            end: snap(clamp(time, lower, upper)),
          };
          onSeek(latest.end);
        }
        setDraft(base.map((item, i) => (i === index ? latest : item)));
      },
      () => {
        setDraft(null);
        if (latest.start !== segment.start || latest.end !== segment.end) {
          onChange(base.map((item, i) => (i === index ? latest : item)));
        }
      }
    );
  };

  const nudge = (
    index: number,
    edge: "start" | "end",
    direction: -1 | 1,
    big: boolean
  ) => {
    if (disabled) return;
    const base = segments.map((segment) => ({ ...segment }));
    const segment = base[index];
    if (!segment) return;
    const previous = base[index - 1];
    const next = base[index + 1];
    const delta = (big ? 1 : 0.1) * direction;
    let latest = { ...segment };

    if (edge === "start") {
      const lower = previous ? previous.end : clipStart;
      const upper = Math.max(lower, segment.end - MIN_SEGMENT);
      latest.start = snap(clamp(segment.start + delta, Math.min(lower, upper), upper));
    } else {
      const lower = segment.start + MIN_SEGMENT;
      const upper = Math.max(lower, next ? next.start : clipEnd);
      latest.end = snap(clamp(segment.end + delta, lower, upper));
    }

    if (latest.start !== segment.start || latest.end !== segment.end) {
      onChange(base.map((item, i) => (i === index ? latest : item)));
      onSeek(edge === "start" ? latest.start : latest.end);
    }
  };

  const handleKey = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
    edge: "start" | "end"
  ) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    nudge(index, edge, event.key === "ArrowLeft" ? -1 : 1, event.shiftKey);
  };

  return (
    <div className="clip-timeline">
      <div className="timeline-meta">
        <span className="mono">{formatTime(clipStart)}</span>
        <span className="timeline-hint">{t("editor.timelineHint")}</span>
        <span className="mono">{formatTime(clipEnd)}</span>
      </div>

      <div className="timeline-ruler" aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick} style={{ left: `${position(tick)}%` }}>
            {formatTime(tick)}
          </span>
        ))}
      </div>

      <div
        ref={trackRef}
        className="timeline-track"
        role="slider"
        tabIndex={0}
        aria-label={t("editor.playhead")}
        aria-valuemin={Math.round(clipStart * 10) / 10}
        aria-valuemax={Math.round(clipEnd * 10) / 10}
        aria-valuenow={Math.round(playhead * 10) / 10}
        onPointerDown={beginScrub}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const delta = (event.shiftKey ? 1 : 0.1) * (event.key === "ArrowLeft" ? -1 : 1);
          onSeek(snap(clamp(playhead + delta, clipStart, clipEnd)));
        }}
      >
        {ticks.map((tick) => (
          <span
            key={tick}
            className="timeline-tick"
            style={{ left: `${position(tick)}%` }}
          />
        ))}

        {view.map((segment, index) => {
          const active = segment.id === selectedId;
          const left = position(segment.start);
          const width = Math.max(0.4, position(segment.end) - left);
          return (
            <div
              key={segment.id}
              className={`timeline-seg ${active ? "active" : ""}`}
              style={{ left: `${left}%`, width: `${width}%` }}
              onPointerDown={(event) => {
                if (disabled) return;
                event.stopPropagation();
                onSelect(segment.id);
                onSeek(segment.start);
              }}
            >
              <span className="timeline-seg-label">
                {formatTime(segment.start)} – {formatTime(segment.end)}
              </span>
              {active && (
                <>
                  <button
                    type="button"
                    className="timeline-handle start"
                    aria-label={t("editor.trimStart")}
                    onPointerDown={(event) => beginDrag(event, index, "start")}
                    onKeyDown={(event) => handleKey(event, index, "start")}
                  />
                  <button
                    type="button"
                    className="timeline-handle end"
                    aria-label={t("editor.trimEnd")}
                    onPointerDown={(event) => beginDrag(event, index, "end")}
                    onKeyDown={(event) => handleKey(event, index, "end")}
                  />
                </>
              )}
            </div>
          );
        })}

        <div
          className="timeline-playhead"
          style={{ left: `${position(playhead)}%` }}
        />
      </div>
    </div>
  );
}
