import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import { drawCaptionFrame, type CaptionStyle } from "../lib/exportVideo";
import { prefersReducedMotion, useInView } from "./fx";

const SHOWN: CaptionStyle[] = [
  "hormozi",
  "karaoke",
  "mrbeast",
  "podcast",
  "tiktok",
  "cinematic",
  "minimal",
  "box",
];

/** Caption styles drawn by the same code that burns them into an export. */
export default function CaptionDemo() {
  const { t } = useLanguage();
  const [style, setStyle] = React.useState<CaptionStyle>("hormozi");
  const [word, setWord] = React.useState(0);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const { ref, inView } = useInView<HTMLDivElement>();
  const text = t("landing.captions.sample");
  const count = text.split(" ").length;

  React.useEffect(() => {
    if (!inView || prefersReducedMotion()) return;
    const timer = window.setInterval(
      () => setWord((value) => (value + 1) % count),
      420
    );
    return () => window.clearInterval(timer);
  }, [inView, count]);

  React.useEffect(() => {
    let live = true;
    const draw = () => {
      if (live && canvasRef.current) {
        drawCaptionFrame(canvasRef.current, style, text, [], word % count);
      }
    };
    draw();
    void document.fonts?.ready.then(draw);
    return () => {
      live = false;
    };
  }, [style, text, word, count]);

  return (
    <div className="caption-demo" ref={ref}>
      <div className="caption-demo-copy">
        <h3>{t("landing.captions.title")}</h3>
        <p>{t("landing.captions.body")}</p>
        <div
          className="caption-demo-styles"
          role="group"
          aria-label={t("export.style")}
        >
          {SHOWN.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={style === item}
              onClick={() => setStyle(item)}
            >
              {t(`export.${item}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="caption-demo-frame">
        <div className="clip-frame" aria-hidden="true">
          <span className="clip-person clip-person-a">
            <i className="clip-head" />
            <i className="clip-shoulders" />
          </span>
        </div>
        <canvas
          ref={canvasRef}
          width={720}
          height={1280}
          role="img"
          aria-label={`${t(`export.${style}`)}: ${text}`}
        />
      </div>
    </div>
  );
}
