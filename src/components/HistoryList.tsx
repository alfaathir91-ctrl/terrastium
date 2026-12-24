import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";
import type { HistoryEntry } from "../lib/projectStore";

type Props = {
  history: HistoryEntry[];
  days: number;
  onOpen: (entry: HistoryEntry) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = String(safe % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Earlier projects on this device, ready to reopen without new tokens. */
export default function HistoryList({
  history,
  days,
  onOpen,
  onDelete,
  onClear,
}: Props) {
  const { t, lang } = useLanguage();
  if (!history.length) return null;

  return (
    <section className="history" aria-labelledby="history-title">
      <header>
        <h2 id="history-title">{t("studio.history.title")}</h2>
        <button type="button" className="btn ghost" onClick={onClear}>
          {t("studio.history.clear")}
        </button>
      </header>
      <ul>
        {history.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="history-open"
              onClick={() => onOpen(entry)}
            >
              <span className="history-kind" aria-hidden="true">
                <Icon
                  name={
                    entry.kind === "youtube"
                      ? "youtube"
                      : entry.kind === "audio"
                        ? "waveform"
                        : "film"
                  }
                  size={17}
                />
              </span>
              <span className="history-copy">
                <strong title={entry.name}>{entry.name}</strong>
                <span>
                  {t("studio.history.clips", { count: entry.clipCount })},{" "}
                  {formatTime(entry.duration)}
                </span>
              </span>
              <time dateTime={new Date(entry.savedAt).toISOString()}>
                {new Date(entry.savedAt).toLocaleDateString(lang, {
                  day: "numeric",
                  month: "short",
                })}
              </time>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => onDelete(entry.id)}
              aria-label={t("studio.history.remove")}
              title={t("studio.history.remove")}
            >
              <Icon name="close" size={14} />
            </button>
          </li>
        ))}
      </ul>
      <p>{t("studio.history.hint", { days })}</p>
    </section>
  );
}
