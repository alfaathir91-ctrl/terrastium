import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import Icon from "./Icon";
import StylePicker from "./StylePicker";
import type { GenSettings } from "./GenerationSettings";
import type { BrollAssetFile } from "../lib/broll";

type Quota = {
  tokens_remaining: number;
  tokens_limit: number;
  unlimited?: boolean;
  highlight_remaining: number;
  plan?: string;
} | null;

type Props = {
  settings: GenSettings;
  quota: Quota;
  onApply: (settings: GenSettings) => void;
  onPickSource: () => void;
  brollAssets: BrollAssetFile[];
  onAddBroll: (files: File[]) => void | Promise<void>;
  onRemoveBroll: (id: string) => void;
  onUpdateBrollTags: (id: string, tags: string[]) => void;
};

const ASPECTS: GenSettings["aspect"][] = ["9:16", "1:1", "16:9"];
const CLIP_COUNTS = [5, 10, 15, 20, 25];

export default function StudioSettings({
  settings,
  quota,
  onApply,
  onPickSource,
  brollAssets,
  onAddBroll,
  onRemoveBroll,
  onUpdateBrollTags,
}: Props) {
  const { t } = useLanguage();
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = React.useState(false);
  const isAdmin = user?.role === "admin";
  const [adminUsers, setAdminUsers] = React.useState<
    Array<{ email: string; username?: string; plan?: string; role?: string }>
  >([]);
  const [adminMsg, setAdminMsg] = React.useState("");
  const [adminBusy, setAdminBusy] = React.useState<string | null>(null);
  const [adminLoading, setAdminLoading] = React.useState(false);

  React.useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    setAdminLoading(true);
    (async () => {
      try {
        const res = await fetch("/api/admin/users");
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && Array.isArray(data?.users)) {
          setAdminUsers(data.users);
        }
      } catch {
        // The card stays empty; the plan buttons fail loudly instead.
      } finally {
        if (!cancelled) setAdminLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  async function setUserPlan(email: string, plan: "free" | "ultra") {
    setAdminMsg("");
    setAdminBusy(email);
    try {
      const res = await fetch("/api/admin/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, plan }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "failed");
      setAdminUsers((prev) =>
        prev.map((item) => (item.email === email ? { ...item, plan } : item))
      );
      setAdminMsg(t("studio.settings.admin.saved", { email }));
    } catch {
      setAdminMsg(t("studio.settings.admin.error"));
    } finally {
      setAdminBusy(null);
    }
  }
  const [clipCount, setClipCount] = React.useState(settings.clipCount);
  const [aspect, setAspect] = React.useState<GenSettings["aspect"]>(settings.aspect);
  const [style, setStyle] = React.useState<GenSettings["style"]>(settings.style);
  const [focus, setFocus] = React.useState(settings.focus);

  const dirty =
    clipCount !== settings.clipCount ||
    aspect !== settings.aspect ||
    style !== settings.style ||
    focus.trim() !== settings.focus;
  const regenerates =
    clipCount !== settings.clipCount || focus.trim() !== settings.focus;

  function save() {
    onApply({
      clipCount: Math.max(5, Math.min(25, Number(clipCount) || 5)),
      aspect,
      style,
      focus: focus.trim(),
    });
  }

  async function signOut() {
    setSigningOut(true);
    await logout();
    window.location.replace("/login");
  }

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
    <div className="settings-layout">
      <section className="settings-card settings-generate">
        <header className="settings-head">
          <span className="overview-label">{t("studio.settings.generation")}</span>
          <p className="muted tiny">{t("studio.settings.generationBody")}</p>
        </header>

        <div className="settings-field">
          <span className="settings-label" id="studio-count-label">
            {t("genSettings.clipCount")}
          </span>
          <div
            className="style-chips"
            role="group"
            aria-labelledby="studio-count-label"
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
          <span className="muted tiny settings-hint">
            {t("genSettings.clipCountHint")}
          </span>
        </div>

        <div className="settings-field">
          <label className="settings-label" htmlFor="studio-focus">
            {t("highlights.focus")}
          </label>
          <input
            id="studio-focus"
            className="trim-input"
            type="text"
            value={focus}
            maxLength={120}
            onChange={(event) => setFocus(event.target.value)}
            placeholder={t("highlights.focusPlaceholder")}
          />
          <span className="muted tiny settings-hint">
            {t("genSettings.focusHint")}
          </span>
        </div>
      </section>

      <section className="settings-card settings-export">
        <header className="settings-head">
          <span className="overview-label">{t("studio.settings.output")}</span>
          <p className="muted tiny">{t("studio.settings.outputBody")}</p>
        </header>

        <div className="settings-field">
          <span className="settings-label" id="studio-aspect-label">
            {t("genSettings.aspect")}
          </span>
          <div
            className="style-chips"
            role="group"
            aria-labelledby="studio-aspect-label"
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

        <div className="settings-field">
          <span className="settings-label" id="studio-style-label">
            {t("genSettings.captionStyle")}
          </span>
          <StylePicker
            value={style}
            onChange={setStyle}
            labelId="studio-style-label"
          />
        </div>
      </section>

      <section className="settings-card settings-broll">
        <header className="settings-head">
          <span className="overview-label">
            {t("studio.settings.broll.title")}
          </span>
          <p className="muted tiny">{t("studio.settings.broll.body")}</p>
        </header>

        <label className="btn btn-glass broll-add">
          <input
            type="file"
            accept="video/*"
            multiple
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              void onAddBroll(files);
            }}
          />
          <Icon name="upload" size={15} />
          {t("studio.settings.broll.add")}
        </label>

        {brollAssets.length === 0 ? (
          <p className="muted tiny">{t("studio.settings.broll.empty")}</p>
        ) : (
          <ul className="broll-list">
            {brollAssets.map((asset) => (
              <li className="broll-item" key={asset.id}>
                <div className="broll-item-head">
                  <span className="broll-name" title={asset.name}>
                    {asset.name}
                  </span>
                  {asset.duration ? (
                    <span className="muted tiny mono">
                      {asset.duration.toFixed(1)}s
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t("studio.settings.broll.remove")}
                    onClick={() => onRemoveBroll(asset.id)}
                  >
                    <Icon name="close" size={14} />
                  </button>
                </div>
                <label className="broll-tags">
                  <span className="muted tiny">
                    {t("studio.settings.broll.tags")}
                  </span>
                  <input
                    className="trim-input"
                    defaultValue={asset.tags.join(", ")}
                    onBlur={(event) =>
                      onUpdateBrollTags(
                        asset.id,
                        event.target.value
                          .split(",")
                          .map((tag) => tag.trim())
                          .filter(Boolean)
                      )
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                  />
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="muted tiny settings-hint">
          {t("studio.settings.broll.session")}
        </p>
      </section>

      <section className="settings-card settings-limit">
        <header className="settings-head">
          <div className="settings-head-row">
            <span className="overview-label">{t("studio.settings.limit")}</span>
            {quota && (
              <span className="plan-pill mono">
                {t(
                  `studio.settings.plan.${
                    quota.plan === "ultra" ? "ultra" : "free"
                  }`
                )}
              </span>
            )}
          </div>
          <p className="muted tiny">{t("studio.settings.limitBody")}</p>
        </header>
        {quota ? (
          <>
            <div className="settings-quota-row">
              <strong className="mono">
                {quota.unlimited
                  ? t("studio.quotaUnlimited")
                  : Math.round(quota.tokens_remaining)}
              </strong>
              <span className="muted tiny">
                {quota.unlimited
                  ? t("studio.settings.unlimitedHint")
                  : t("studio.settings.ofLimit", {
                      limit: Math.round(quota.tokens_limit),
                    })}
              </span>
            </div>
            <div
              className="quota-bar"
              role="progressbar"
              aria-label={t("studio.settings.limit")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={usedPct}
            >
              <div style={{ width: `${usedPct}%` }} />
            </div>
            {!quota.unlimited && (
              <p className="muted tiny settings-hint">
                {t("studio.settings.highlightsLeft", {
                  count: quota.tokens_remaining,
                })}
              </p>
            )}
            <p className="muted tiny settings-hint">
              {t("studio.settings.resetsAt")}
            </p>
          </>
        ) : (
          <p className="muted tiny">{t("studio.settings.limitEmpty")}</p>
        )}
        <button type="button" className="btn btn-glass" onClick={onPickSource}>
          <Icon name="upload" size={15} />
          {t("studio.settings.replaceSource")}
        </button>
      </section>

      <section className="settings-card settings-account">
        <header className="settings-head">
          <span className="overview-label">{t("studio.settings.account")}</span>
          <p className="muted tiny">{t("studio.settings.accountBody")}</p>
        </header>
        <div className="settings-account-body">
          <div className="settings-account-info">
            {user?.picture && (
              <img
                className="nav-avatar"
                src={user.picture}
                alt=""
                referrerPolicy="no-referrer"
              />
            )}
            <div>
              <strong>
                {user?.username
                  ? `@${user.username}`
                  : user?.name || user?.email || t("studio.settings.accountEmpty")}
              </strong>
              <span className="muted tiny">{user?.email || "—"}</span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-glass settings-signout"
            onClick={signOut}
            disabled={signingOut}
          >
            <Icon name="close" size={15} />
            {t("auth.signOut")}
          </button>
        </div>
      </section>

      {isAdmin && (
        <section className="settings-card settings-admin">
          <header className="settings-head">
            <span className="overview-label">
              {t("studio.settings.admin.title")}
            </span>
            <p className="muted tiny">{t("studio.settings.admin.body")}</p>
          </header>
          {adminLoading ? (
            <p className="muted tiny admin-msg">{t("studio.settings.admin.loading")}</p>
          ) : adminUsers.length === 0 ? (
            <p className="muted tiny admin-msg">{t("studio.settings.admin.empty")}</p>
          ) : (
            <ul className="admin-user-list">
              {adminUsers.map((item) => (
                <li className="admin-user-row" key={item.email}>
                  <span className="admin-user-email mono" title={item.email}>
                    {item.email}
                    {item.role === "admin" && (
                      <span className="admin-role-pill">
                        {t("studio.settings.admin.role")}
                      </span>
                    )}
                  </span>
                  <span className="admin-plan-badge mono">
                    {item.plan === "ultra"
                      ? t("studio.settings.admin.pro")
                      : t("studio.settings.admin.free")}
                  </span>
                  <span className="admin-plan-actions">
                    <button
                      type="button"
                      className="btn btn-glass"
                      disabled={adminBusy === item.email || item.plan !== "ultra"}
                      onClick={() => void setUserPlan(item.email, "free")}
                    >
                      {t("studio.settings.admin.free")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={adminBusy === item.email || item.plan === "ultra"}
                      onClick={() => void setUserPlan(item.email, "ultra")}
                    >
                      {t("studio.settings.admin.pro")}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {adminMsg && (
            <p className="muted tiny admin-msg" role="status">
              {adminMsg}
            </p>
          )}
        </section>
      )}

      <footer className="settings-actions">
        <span className="muted tiny settings-save-hint" aria-live="polite">
          <span
            className="settings-dirty-dot"
            data-dirty={dirty}
            aria-hidden="true"
          />
          {dirty
            ? regenerates
              ? t("studio.settings.saveRegenHint")
              : t("studio.settings.saveHint")
            : t("studio.settings.saved")}
        </span>
        <button
          type="button"
          className="btn btn-primary"
          onClick={save}
          disabled={!dirty}
        >
          <Icon name="check" size={15} />
          {t("studio.settings.save")}
        </button>
      </footer>
    </div>
  );
}
