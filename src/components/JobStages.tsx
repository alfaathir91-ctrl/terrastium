import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";
import TimeLeft from "./TimeLeft";

export type JobStage = "audio" | "transcribe" | "clips" | "done";

const ORDER: JobStage[] = ["audio", "transcribe", "clips"];

type Props = {
  stage: JobStage;
  /** Progress of the running stage, when it can be measured. */
  pct?: number;
  seconds: number;
  after?: number;
  /** Which part of a long video is being worked on. */
  detail?: string;
  /** False while nothing is being worked on. */
  running: boolean;
  failed?: boolean;
  onStop?: () => void;
};

/** Where the job is, as a list that fills from top to bottom. */
export default function JobStages({
  stage,
  pct,
  seconds,
  after,
  detail,
  running,
  failed = false,
  onStop,
}: Props) {
  const { t } = useLanguage();
  const at = stage === "done" ? ORDER.length : ORDER.indexOf(stage);

  return (
    <ol className="job-stages">
      {ORDER.map((id, index) => {
        const state =
          index < at
            ? "done"
            : index > at
              ? "todo"
              : running
                ? "live"
                : failed
                  ? "failed"
                  : "todo";
        return (
          <li key={id} data-state={state}>
            <span className="job-dot" aria-hidden="true">
              {state === "done" && <Icon name="check" size={13} />}
              {state === "failed" && <Icon name="close" size={13} />}
            </span>
            <div className="job-copy">
              <strong>{t(`stages.${id}`)}</strong>
              {state === "live" ? (
                <div role="status">
                  <span>{detail || t(`stages.${id}Body`)}</span>
                  <TimeLeft key={id} seconds={seconds} pct={pct} after={after} />
                </div>
              ) : (
                state === "todo" && <span>{t(`stages.${id}Body`)}</span>
              )}
            </div>
            {state === "live" && pct !== undefined && (
              <span className="job-pct mono">{Math.round(pct)}%</span>
            )}
            {state === "live" && (
              <span
                className="job-bar"
                data-open={pct === undefined}
                aria-hidden="true"
              >
                <i style={{ width: `${pct === undefined ? 34 : Math.max(2, pct)}%` }} />
              </span>
            )}
            {state === "live" && onStop && (
              <button type="button" className="btn ghost job-stop" onClick={onStop}>
                {t("transcribe.batchCancel")}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
