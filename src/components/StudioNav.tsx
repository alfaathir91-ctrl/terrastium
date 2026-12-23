import { useLanguage } from "../hooks/useLanguage";
import Icon, { type IconName } from "./Icon";
import type { StudioView } from "../lib/studioTypes";
import { NumberTicker, useSlidingIndicator } from "./fx";

type Quota = {
  tokens_remaining: number;
  tokens_limit: number;
  unlimited?: boolean;
  plan?: string;
} | null;

type Props = {
  view: StudioView;
  onNavigate: (view: StudioView) => void;
  projectName: string | null;
  flowLabel: string;
  flowState: string;
  segmentCount: number;
  clipCount: number;
  quota: Quota;
  onNewImport: () => void;
  className?: string;
};

const ITEMS: Array<{
  id: StudioView;
  icon: IconName;
  label: string;
}> = [
  { id: "overview", icon: "layers", label: "studio.nav.overview" },
  { id: "import", icon: "upload", label: "studio.nav.import" },
  { id: "transcript", icon: "captions", label: "studio.nav.transcript" },
  { id: "highlights", icon: "sparkles", label: "studio.nav.highlights" },
  { id: "settings", icon: "settings", label: "studio.nav.settings" },
];

export default function StudioNav({
  view,
  onNavigate,
  projectName,
  flowLabel,
  flowState,
  segmentCount,
  clipCount,
  quota,
  onNewImport,
  className,
}: Props) {
  const { t } = useLanguage();
  const navRef = useSlidingIndicator<HTMLElement>('[data-active="true"]', view);
  const usedPct =
    quota && !quota.unlimited
      ? Math.min(
          100,
          Math.round(
            ((quota.tokens_limit - quota.tokens_remaining) /
              Math.max(1, quota.tokens_limit)) *
              100
          )
        )
      : 0;

  return (
    <aside className={`studio-rail ${className || ""}`}>
      <div className="studio-rail-brand">
        <span className="studio-rail-mark" aria-hidden="true">
          <img src="/terrastium-mark.png" alt="" width={30} height={30} />
        </span>
        <span className="studio-rail-word">
          Terrastium
          <small>{t("studio.nav.studio")}</small>
        </span>
      </div>

      <div className="studio-project">
        <span className="studio-project-label">{t("studio.nav.project")}</span>
        <strong title={projectName || undefined}>
          {projectName || t("studio.nav.untitled")}
        </strong>
        <span className="flow-state" data-state={flowState}>
          {flowLabel}
        </span>
      </div>

      <nav className="studio-nav" aria-label={t("studio.nav.label")} ref={navRef}>
        {ITEMS.map((item) => {
          const active = view === item.id;
          const badge =
            item.id === "transcript" && segmentCount > 0
              ? segmentCount
              : item.id === "highlights" && clipCount > 0
                ? clipCount
                : null;
          return (
            <button
              key={item.id}
              type="button"
              className="studio-nav-item"
              data-studio-view={item.id}
              data-active={active}
              aria-current={active ? "page" : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <span className="studio-nav-icon" aria-hidden="true">
                <Icon name={item.icon} size={17} />
              </span>
              <span>{t(item.label)}</span>
              {badge !== null && (
                <span className="studio-nav-badge mono">
                  <NumberTicker value={badge} />
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="studio-rail-foot">
        {quota && (
          <div className="studio-rail-quota">
            <div className="studio-rail-quota-row">
              <span>
                {t("studio.nav.quota")}
                {quota.plan && !quota.unlimited
                  ? ` · ${
                      quota.plan === "ultra"
                        ? t("studio.settings.plan.ultra")
                        : t("studio.settings.plan.free")
                    }`
                  : ""}
              </span>
              <span className="mono">
                {quota.unlimited
                  ? t("studio.quotaUnlimited")
                  : Math.round(quota.tokens_remaining)}
              </span>
            </div>
            <div
              className="quota-bar"
              role="progressbar"
              aria-label={t("studio.nav.quota")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={usedPct}
            >
              <div style={{ width: `${usedPct}%` }} />
            </div>
            <div className="studio-rail-quota-foot">
              <span>
                {quota.unlimited
                  ? t("studio.settings.unlimitedHint")
                  : t("studio.nav.ofLimit", {
                      limit: Math.round(quota.tokens_limit),
                    })}
              </span>
              {!quota.unlimited && (
                <span className="mono">{usedPct}%</span>
              )}
            </div>
          </div>
        )}
        <button
          type="button"
          className="btn btn-glass studio-rail-import"
          onClick={onNewImport}
        >
          <Icon name="plus" size={15} />
          {t("studio.nav.newImport")}
        </button>
      </div>
    </aside>
  );
}
