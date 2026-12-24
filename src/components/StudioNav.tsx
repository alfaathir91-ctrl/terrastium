import React from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "../hooks/useLanguage";
import Icon, { type IconName } from "./Icon";
import type { StudioView } from "../lib/studioTypes";
import { NumberTicker, useSlidingIndicator } from "./fx";

type Props = {
  view: StudioView;
  onNavigate: (view: StudioView) => void;
  segmentCount: number;
  clipCount: number;
  busy: boolean;
  quota: {
    tokens_remaining: number;
    tokens_limit: number;
    unlimited?: boolean;
  } | null;
  /** Shown once a project is open. */
  onNewImport?: () => void;
};

const ITEMS: Array<{ id: StudioView; icon: IconName }> = [
  { id: "import", icon: "wand" },
  { id: "highlights", icon: "sparkles" },
  { id: "transcript", icon: "captions" },
  { id: "settings", icon: "settings" },
];

/**
 * Studio tabs. They live inside the top bar on wide screens and become a
 * thumb-reachable bar at the bottom of a phone, so the work gets full width.
 */
export default function StudioNav({
  view,
  onNavigate,
  segmentCount,
  clipCount,
  busy,
  quota,
  onNewImport,
}: Props) {
  const { t, lang } = useLanguage();
  const [slots, setSlots] = React.useState<{
    tabs: HTMLElement | null;
    actions: HTMLElement | null;
  }>({ tabs: null, actions: null });

  React.useLayoutEffect(() => {
    setSlots({
      tabs: document.getElementById("studio-tabs-slot"),
      actions: document.getElementById("studio-actions-slot"),
    });
  }, []);

  if (!slots.tabs) return null;
  return (
    <>
      {createPortal(
        <Tabs key={lang} {...{ view, onNavigate, segmentCount, clipCount, busy }} />,
        slots.tabs
      )}
      {slots.actions &&
        createPortal(
          <>
            {quota && (
              <button
                type="button"
                className="studio-quota"
                onClick={() => onNavigate("settings")}
                title={t("studio.nav.quota")}
                aria-label={`${t("studio.nav.quota")}: ${
                  quota.unlimited
                    ? t("studio.settings.unlimitedHint")
                    : Math.round(quota.tokens_remaining)
                }`}
              >
                {quota.unlimited
                  ? t("studio.quotaUnlimited")
                  : Math.round(quota.tokens_remaining)}
                <span>{t("studio.nav.tokens")}</span>
              </button>
            )}
            {onNewImport && (
              <button
                type="button"
                className="btn btn-glass studio-new"
                onClick={onNewImport}
              >
                <Icon name="plus" size={15} />
                <span>{t("studio.nav.newImport")}</span>
              </button>
            )}
          </>,
          slots.actions
        )}
    </>
  );
}

function Tabs({
  view,
  onNavigate,
  segmentCount,
  clipCount,
  busy,
}: Pick<
  Props,
  "view" | "onNavigate" | "segmentCount" | "clipCount" | "busy"
>) {
  const { t } = useLanguage();
  const ref = useSlidingIndicator<HTMLElement>('[data-active="true"]', view);

  return (
    <nav className="studio-tabs" aria-label={t("studio.nav.label")} ref={ref}>
      {ITEMS.map((item) => {
        const active = view === item.id;
        const badge = item.id === "highlights" && clipCount > 0;
        return (
          <button
            key={item.id}
            type="button"
            className="studio-tab"
            data-active={active}
            data-ready={
              item.id === "transcript" ? segmentCount > 0 : undefined
            }
            aria-current={active ? "page" : undefined}
            onClick={() => onNavigate(item.id)}
          >
            <Icon name={item.icon} size={17} />
            <span>{t(`studio.nav.${item.id}`)}</span>
            {badge && (
              <span className="studio-tab-badge">
                <NumberTicker value={clipCount} />
              </span>
            )}
            {item.id === "import" && busy && (
              <span className="studio-tab-busy" aria-hidden="true" />
            )}
          </button>
        );
      })}
    </nav>
  );
}
