import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import {
  CAPTION_STYLES,
  drawCaptionPreview,
  type CaptionStyle,
} from "../lib/exportVideo";

type Props = {
  value: CaptionStyle;
  onChange: (style: CaptionStyle) => void;
  disabled?: boolean;
  labelId?: string;
};

function StylePreview({
  style,
  sample,
}: {
  style: CaptionStyle;
  sample: string;
}) {
  const ref = React.useRef<HTMLCanvasElement | null>(null);

  React.useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const keyword = sample.split(/\s+/).pop();
    drawCaptionPreview(canvas, style, sample, keyword ? [keyword] : []);
  }, [style, sample]);

  return <canvas ref={ref} width={320} height={180} aria-hidden="true" />;
}

export default function StylePicker({
  value,
  onChange,
  disabled,
  labelId,
}: Props) {
  const { t } = useLanguage();
  const sample = t("export.sampleCaption");

  return (
    <div className="style-picker" role="group" aria-labelledby={labelId}>
      {CAPTION_STYLES.map((style) => (
        <button
          key={style}
          type="button"
          className={`style-preview-card ${value === style ? "active" : ""}`}
          onClick={() => onChange(style)}
          disabled={disabled}
          aria-pressed={value === style}
        >
          <StylePreview style={style} sample={sample} />
          <span>{t(`export.${style}`)}</span>
        </button>
      ))}
    </div>
  );
}
