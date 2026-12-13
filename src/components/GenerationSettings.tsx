import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";
import StylePicker from "./StylePicker";
import type { CaptionStyle } from "../lib/exportVideo";

export type GenSettings = {
  clipDuration: number;
  aspect: "9:16" | "1:1" | "16:9";
  style: CaptionStyle;
};

type Props = {
  settings: GenSettings;
  onApply: (settings: GenSettings) => void;
  onClose: () => void;
};

const ASPECTS: GenSettings["aspect"][] = ["9:16", "1:1", "16:9"];
const DURATIONS = [5, 10, 15, 20, 25];

export default function GenerationSettings({ settings, onApply, onClose }: Props) {
  const { t } = useLanguage();
  const [clipDuration, setClipDuration] = React.useState(settings.clipDuration);
  const [aspect, setAspect] = React.useState<GenSettings["aspect"]>(settings.aspect);
  const [style, setStyle] = React.useState<GenSettings["style"]>(settings.style);

  function apply() {
    const duration = Math.max(5, Math.min(60, Number(clipDuration) || 15));
    onApply({ clipDuration: duration, aspect, style });
    onClose();
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal glass" role="dialog" aria-modal="true">
        <header className="modal-head">
          <div>
            <h3>{t("genSettings.title")}</h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={t("genSettings.cancel")}
          >
            <Icon name="close" size={16} />
          </button>
        </header>

        <div className="style-row">
          <span className="muted tiny" id="gen-duration-label">
            {t("genSettings.clipDuration")}
          </span>
          <div
            className="style-chips"
            role="group"
            aria-labelledby="gen-duration-label"
          >
            {DURATIONS.map((item) => (
              <button
                key={item}
                type="button"
                className={`style-chip ${clipDuration === item ? "active" : ""}`}
                onClick={() => setClipDuration(item)}
                aria-pressed={clipDuration === item}
              >
                {item}s
              </button>
            ))}
          </div>
          <span className="muted tiny style-hint">
            {t("genSettings.clipDurationHint")}
          </span>
        </div>

        <div className="style-row">
          <span className="muted tiny" id="gen-aspect-label">
            {t("genSettings.aspect")}
          </span>
          <div
            className="style-chips"
            role="group"
            aria-labelledby="gen-aspect-label"
          >
            {ASPECTS.map((item) => (
              <button
                key={item}
                type="button"
                className={`style-chip ${aspect === item ? "active" : ""}`}
                onClick={() => setAspect(item)}
                aria-pressed={aspect === item}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="style-row">
          <span className="muted tiny" id="gen-style-label">
            {t("genSettings.captionStyle")}
          </span>
          <StylePicker
            value={style}
            onChange={setStyle}
            labelId="gen-style-label"
          />
        </div>

        <div className="tool-actions modal-actions">
          <button type="button" className="btn primary" onClick={apply}>
            {t("genSettings.apply")}
          </button>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("genSettings.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
