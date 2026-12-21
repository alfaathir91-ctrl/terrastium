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
  /** Export aspect ("9:16", "1:1", "16:9"). Defaults to vertical. */
  aspect?: string;
};

/**
 * Canvas size for a caption preview that matches the export framing.
 * The long side stays at 320px so the card layout scales cleanly.
 */
function previewSize(aspect?: string) {
  const match = /^(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)$/.exec(
    (aspect || "").trim()
  );
  const w = match ? Number(match[1]) : 9;
  const h = match ? Number(match[2]) : 16;
  if (!w || !h) return { width: 180, height: 320 };
  const long = 320;
  const short = Math.max(90, Math.round((long * Math.min(w, h)) / Math.max(w, h)));
  return w >= h ? { width: long, height: short } : { width: short, height: long };
}

function StylePreview({
  style,
  sample,
  aspect,
}: {
  style: CaptionStyle;
  sample: string;
  aspect?: string;
}) {
  const ref = React.useRef<HTMLCanvasElement | null>(null);
  const { width, height } = previewSize(aspect);

  React.useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const keyword = sample.split(/\s+/).pop();
    drawCaptionPreview(canvas, style, sample, keyword ? [keyword] : []);
  }, [style, sample, width, height]);

  return <canvas ref={ref} width={width} height={height} aria-hidden="true" />;
}

export default function StylePicker({
  value,
  onChange,
  disabled,
  labelId,
  aspect,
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
          <StylePreview style={style} sample={sample} aspect={aspect} />
          <span>{t(`export.${style}`)}</span>
        </button>
      ))}
    </div>
  );
}
