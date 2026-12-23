import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";
import { KaraokeText, useInView, waveHeight } from "./fx";

const BARS = 120;
const CLIPS = [
  { score: 94, time: "00:32", face: "a" },
  { score: 88, time: "00:18", face: "b" },
  { score: 81, time: "00:41", face: "c" },
];

/**
 * The product in one loop: a playhead scans a long recording, and each strong
 * moment it passes lights up and rises out of the timeline as a vertical clip.
 * All timing lives in motion.css; without animation it shows the end state.
 */
export default function HeroTimeline() {
  const { t } = useLanguage();
  const { ref, inView } = useInView<HTMLDivElement>();

  return (
    <div
      className="scan-stage"
      data-live={inView}
      ref={ref}
      aria-hidden="true"
    >
      <div className="scan-clips">
        {CLIPS.map((clip, i) => (
          <div className={`scan-clip scan-clip-${i + 1}`} key={clip.face}>
            <div className="clip-frame">
              <span className={`clip-person clip-person-${clip.face}`}>
                <i className="clip-head" />
                <i className="clip-shoulders" />
              </span>
              <span className="clip-caption">
                <KaraokeText text={t(`landing.hero.demoCaption${i + 1}`)} />
              </span>
              <span className="scan-score">{clip.score}</span>
              <span className="clip-time mono">{clip.time}</span>
            </div>
            <span className="scan-stem" />
          </div>
        ))}
      </div>

      <div className="scan-deck">
        <div className="scan-head">
          <span className="scan-file">
            <Icon name="film" size={15} />
            {t("landing.promise.longLabel")}
          </span>
          <span className="scan-found">
            <Icon name="sparkles" size={14} />
            {t("landing.hero.floatHook")}
          </span>
        </div>
        <div className="scan-wave">
          {Array.from({ length: BARS }).map((_, i) => (
            <i
              key={i}
              style={{ "--h": `${waveHeight(i)}%` } as React.CSSProperties}
            />
          ))}
          {CLIPS.map((clip, i) => (
            <span className={`scan-hot scan-hot-${i + 1}`} key={clip.face} />
          ))}
          <span className="scan-track">
            <span className="scan-playhead" />
          </span>
        </div>
        <div className="scan-foot">
          <span className="mono">00:00:00</span>
          <span>
            <Icon name="shield" size={13} />
            {t("landing.hero.demoPrivate")}
          </span>
          <span className="mono">01:12:40</span>
        </div>
      </div>
    </div>
  );
}
