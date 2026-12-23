import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import { roundedLeft, secondsLeft } from "../lib/timeEstimate";
import Icon from "./Icon";

type Props = {
  /** Estimated length of the running stage, in seconds. */
  seconds: number;
  /** Real progress of the running stage (0-100), when it is known. */
  pct?: number;
  /** Estimated length of the stages that still follow. */
  after?: number;
};

/** Counts down from the moment it appears, so mount it when the work starts. */
export default function TimeLeft({ seconds, pct, after = 0 }: Props) {
  const { t } = useLanguage();
  const [startedAt] = React.useState(() => performance.now());
  const [now, setNow] = React.useState(startedAt);

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const stageLeft = secondsLeft(seconds, (now - startedAt) / 1000, pct);
  const left = Math.max(0, stageLeft) + after;
  const late = stageLeft < -5 && !(pct !== undefined && pct >= 95);
  let text: string;
  if (late && after <= 0) {
    text = t("eta.late");
  } else if (left < 3) {
    text = t("eta.almost");
  } else {
    const { unit, value } = roundedLeft(left);
    text = t(unit === "minutes" ? "eta.leftMinutes" : "eta.leftSeconds", {
      n: value,
    });
  }

  // A live region would read out every tick.
  return (
    <span className="time-left mono" aria-live="off">
      <Icon name="clock" size={13} />
      {text}
    </span>
  );
}
