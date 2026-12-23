import type { CSSProperties } from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";
import type { HighlightClip } from "./Highlights";
import type { StudioView } from "../lib/studioTypes";
import type { HistoryEntry } from "../lib/projectStore";
import { BorderBeam, NumberTicker, waveHeight } from "./fx";

type Quota = {
  tokens_remaining: number;
  tokens_limit: number;
  unlimited?: boolean;
  highlight_remaining: number;
} | null;

type SourceInfo = {
  name: string;
  kind: "audio" | "video" | "youtube";
} | null;

type Props = {
  source: SourceInfo;
  duration: number;
  segmentCount: number;
  clips: HighlightClip[];
  quota: Quota;
  history: HistoryEntry[];
  historyDays: number;
  onOpenHistory: (entry: HistoryEntry) => void;
  onDeleteHistory: (id: string) => void;
  onClearHistory: () => void;
  onPick: () => void;
  onNavigate: (view: StudioView) => void;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function StudioOverview({
  source,
  duration,
  segmentCount,
  clips,
  quota,
  history,
  historyDays,
  onOpenHistory,
  onDeleteHistory,
  onClearHistory,
  onPick,
  onNavigate,
}: Props) {
  const { t } = useLanguage();
  const hasSource = Boolean(source);
  const hasTranscript = segmentCount > 0;
  const hasClips = clips.length > 0;

  const steps: Array<{
    id: StudioView;
    label: string;
    body: string;
    state: "done" | "active" | "pending";
  }> = [
    {
      id: "import",
      label: t("studio.overview.step1"),
      body: hasSource ? source!.name : t("studio.overview.step1Body"),
      state: hasSource ? "done" : "active",
    },
    {
      id: "transcript",
      label: t("studio.overview.step2"),
      body: hasTranscript
        ? t("studio.overview.step2Done", { count: segmentCount })
        : t("studio.overview.step2Body"),
      state: hasTranscript ? "done" : hasSource ? "active" : "pending",
    },
    {
      id: "highlights",
      label: t("studio.overview.step3"),
      body: hasClips
        ? t("studio.overview.step3Done", { count: clips.length })
        : t("studio.overview.step3Body"),
      state: hasClips ? "done" : hasTranscript ? "active" : "pending",
    },
  ];
  const doneCount = steps.filter((step) => step.state === "done").length;

  const stats = [
    {
      label: t("studio.overview.statLength"),
      value: duration > 0 ? formatTime(duration) : "—",
      meta: source ? t(`studio.sourceKind.${source.kind}`) : t("studio.overview.statEmpty"),
    },
    {
      label: t("studio.overview.statSegments"),
      value: segmentCount > 0 ? <NumberTicker value={segmentCount} /> : "—",
      meta: t("studio.overview.statSegmentsMeta"),
    },
    {
      label: t("studio.overview.statClips"),
      value: hasClips ? <NumberTicker value={clips.length} /> : "—",
      meta: t("studio.overview.statClipsMeta"),
    },
    {
      label: t("studio.overview.statQuota"),
      value: quota
        ? quota.unlimited
          ? t("studio.quotaUnlimited")
          : <NumberTicker value={Math.round(quota.tokens_remaining)} />
        : "—",
      meta: quota
        ? quota.unlimited
          ? t("studio.overview.statQuotaMetaUnlimited")
          : t("studio.overview.statQuotaMeta", {
              count: quota.tokens_remaining,
            })
        : t("studio.overview.statEmpty"),
    },
  ];

  return (
    <div className="overview-grid">
      <section className="overview-start" data-reveal="1">
        <BorderBeam />
        <div className="overview-start-copy">
          <span className="overview-kicker">
            <span className="overview-live-dot" aria-hidden="true" />
            {source
              ? t("studio.overview.startKickerActive")
              : t("studio.overview.startKicker")}
          </span>
          <h2>
            {source
              ? t("studio.overview.startTitleActive")
              : t("studio.overview.startTitle")}
          </h2>
          <p>
            {source
              ? t("studio.overview.startBodyActive")
              : t("studio.overview.startBody")}
          </p>
          <div className="overview-actions">
            <button type="button" className="btn btn-primary" onClick={onPick}>
              <Icon name="upload" size={16} />
              {t("studio.overview.upload")}
            </button>
            <button
              type="button"
              className="btn btn-glass"
              onClick={() => onNavigate("import")}
            >
              <Icon name="globe" size={16} />
              {t("studio.overview.link")}
            </button>
          </div>
        </div>
        <div className="overview-visual" aria-hidden="true">
          <span className="overview-wave">
            {Array.from({ length: 40 }).map((_, i) => (
              <i
                key={i}
                style={
                  { "--i": i, "--h": `${waveHeight(i + 9)}%` } as CSSProperties
                }
              />
            ))}
            <span className="overview-moment" />
            <span className="overview-playhead" />
          </span>
          <span className="overview-visual-caption mono">
            {source ? formatTime(duration) : "00:00"}
          </span>
        </div>
      </section>

      <section className="overview-card overview-pipeline" data-reveal="2">
        <header className="overview-section-head">
          <div>
            <span className="overview-label">{t("studio.overview.pipeline")}</span>
            <p className="muted tiny">{t("studio.overview.pipelineHint")}</p>
          </div>
          <span className="overview-count mono">
            {doneCount}/{steps.length}
          </span>
        </header>
        <ol
          className="pipeline-list"
          style={{ "--done": doneCount / steps.length } as CSSProperties}
        >
          {steps.map((step, index) => (
            <li key={step.id}>
              <button
                type="button"
                className="pipeline-step"
                data-state={step.state}
                onClick={() => onNavigate(step.id)}
              >
                <span className="pipeline-dot">
                  {step.state === "done" ? (
                    <Icon name="check" size={13} />
                  ) : (
                    String(index + 1).padStart(2, "0")
                  )}
                </span>
                <span className="pipeline-copy">
                  <strong>{step.label}</strong>
                  <span>{step.body}</span>
                </span>
                <span className="pipeline-arrow" aria-hidden="true">
                  <Icon name="arrow" size={14} />
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>

      <section className="overview-stats" data-reveal="3">
        {stats.map((stat) => (
          <div className="overview-stat" key={stat.label}>
            <span className="overview-stat-label">{stat.label}</span>
            <strong>{stat.value}</strong>
            <span className="overview-stat-meta">{stat.meta}</span>
          </div>
        ))}
      </section>

      <section className="overview-card overview-recent" data-reveal="4">
        <header className="overview-section-head">
          <div>
            <span className="overview-label">{t("studio.overview.recent")}</span>
            <p className="muted tiny">{t("studio.overview.recentHint")}</p>
          </div>
          {hasClips && (
            <button
              type="button"
              className="btn btn-glass overview-open"
              onClick={() => onNavigate("highlights")}
            >
              {t("studio.overview.openHighlights")}
              <Icon name="arrow" size={14} />
            </button>
          )}
        </header>

        {hasClips ? (
          <ul className="recent-clips">
            {clips.slice(0, 4).map((clip, index) => (
              <li key={`${clip.start}-${clip.title}`}>
                <button
                  type="button"
                  className="recent-clip"
                  onClick={() => onNavigate("highlights")}
                >
                  <span className="recent-rank mono">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="recent-copy">
                    <strong>{clip.title}</strong>
                    <span>
                      {formatTime(clip.start)}–{formatTime(clip.end)} ·{" "}
                      {t("studio.overview.virality", {
                        score: Math.round(clip.virality),
                      })}
                    </span>
                  </span>
                  <span className="recent-arrow" aria-hidden="true">
                    <Icon name="arrow" size={15} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="overview-empty">
            <span className="overview-empty-icon">
              <Icon name="sparkles" size={20} />
            </span>
            <div>
              <strong>{t("studio.overview.noClips")}</strong>
              <p className="muted tiny">{t("studio.overview.noClipsHint")}</p>
            </div>
            <button
              type="button"
              className="btn btn-glass"
              onClick={() => onNavigate(hasTranscript ? "highlights" : "import")}
            >
              {hasTranscript
                ? t("studio.overview.openHighlights")
                : t("studio.overview.openImport")}
              <Icon name="arrow" size={14} />
            </button>
          </div>
        )}
      </section>

      {history.length > 0 && (
        <section className="overview-card overview-history" data-reveal="4">
          <header className="overview-section-head">
            <div>
              <span className="overview-label">{t("studio.history.title")}</span>
              <p className="muted tiny">
                {t("studio.history.hint", { days: historyDays })}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-glass overview-open"
              onClick={onClearHistory}
            >
              {t("studio.history.clear")}
            </button>
          </header>
          <ul className="recent-clips">
            {history.map((entry) => (
              <li className="history-item" key={entry.id}>
                <button
                  type="button"
                  className="recent-clip"
                  onClick={() => onOpenHistory(entry)}
                >
                  <span className="recent-rank mono">
                    {new Date(entry.savedAt).toLocaleDateString(undefined, {
                      day: "2-digit",
                      month: "short",
                    })}
                  </span>
                  <span className="recent-copy">
                    <strong title={entry.name}>{entry.name}</strong>
                    <span>
                      {t(`studio.sourceKind.${entry.kind}`)} ·{" "}
                      {t("studio.history.clips", { count: entry.clipCount })} ·{" "}
                      {formatTime(entry.duration)}
                    </span>
                  </span>
                  <span className="recent-arrow" aria-hidden="true">
                    <Icon name="arrow" size={15} />
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn history-delete"
                  onClick={() => onDeleteHistory(entry.id)}
                  aria-label={t("studio.history.remove")}
                  title={t("studio.history.remove")}
                >
                  <Icon name="close" size={14} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
