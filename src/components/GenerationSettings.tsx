import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";
import StylePicker from "./StylePicker";
import type { CaptionStyle } from "../lib/exportVideo";

export type GenSettings = {
  clipCount: number;
  aspect: "9:16" | "1:1" | "16:9";
  style: CaptionStyle;
  focus: string;
};

type Props = {
  settings: GenSettings;
  onApply: (settings: GenSettings) => void;
  onClose: () => void;
};

const ASPECTS: GenSettings["aspect"][] = ["9:16", "1:1", "16:9"];
const CLIP_COUNTS = [5, 10, 15, 20, 25];

export default function GenerationSettings({ settings, onApply, onClose }: Props) {
  const { t } = useLanguage();
  const [clipCount, setClipCount] = React.useState(settings.clipCount);
  const [aspect, setAspect] = React.useState<GenSettings["aspect"]>(settings.aspect);
  const [style, setStyle] = React.useState<GenSettings["style"]>(settings.style);
  const [focus, setFocus] = React.useState(settings.focus);

  function apply() {
    const count = Math.max(5, Math.min(25, Number(clipCount) || 5));
    onApply({ clipCount: count, aspect, style, focus: focus.trim() });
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
          <span className="muted tiny" id="gen-count-label">
            {t("genSettings.clipCount")}
          </span>
          <div
            className="style-chips"
            role="group"
            aria-labelledby="gen-count-label"
          >
            {CLIP_COUNTS.map((item) => (
              <button
                key={item}
                type="button"
                className={`style-chip ${clipCount === item ? "active" : ""}`}
                onClick={() => setClipCount(item)}
                aria-pressed={clipCount === item}
              >
                {item}
              </button>
            ))}
          </div>
          <span className="muted tiny style-hint">
            {t("genSettings.clipCountHint")}
          </span>
        </div>

        <div className="style-row">
          <span className="muted tiny" id="gen-focus-label">
            {t("highlights.focus")}
          </span>
          <input
            className="trim-input"
            type="text"
            value={focus}
            maxLength={120}
            onChange={(event) => setFocus(event.target.value)}
            placeholder={t("highlights.focusPlaceholder")}
            aria-labelledby="gen-focus-label"
          />
          <span className="muted tiny style-hint">
            {t("genSettings.focusHint")}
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
