import React from "react";
import Brand from "./Brand";
import Icon from "./Icon";
import { useLanguage } from "../hooks/useLanguage";
import { useTheme } from "../hooks/useTheme";
import { useAuth } from "../hooks/useAuth";

type Props = {
  variant?: "landing" | "app";
};

const LINKS = [
  { href: "#product", key: "nav.product" },
  { href: "#features", key: "nav.features" },
  { href: "#how", key: "nav.how" },
  { href: "#faq", key: "nav.faq" },
];

export default function Nav({ variant = "landing" }: Props) {
  const { t, lang, setLang } = useLanguage();
  const { theme, toggle } = useTheme();
  const { user, configured, loading: authLoading, logout } = useAuth();
  const [scrolled, setScrolled] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [open, setOpen] = React.useState(false);
  const [videoLink, setVideoLink] = React.useState("");

  function submitVideoLink(event: React.FormEvent) {
    event.preventDefault();
    const value = videoLink.trim();
    if (!value) return;
    try {
      sessionStorage.setItem("terrastium-import-url", value);
    } catch {
      // Storage can be unavailable; the studio still accepts a pasted link.
    }
    window.location.href = "/dashboard";
  }

  React.useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setScrolled(window.scrollY > 12);
      setProgress(max > 0 ? Math.min(1, window.scrollY / max) : 0);
    };
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const prefix = variant === "app" ? "/" : "";

  return (
    <>
      {variant === "landing" && (
        <span
          className="scroll-progress"
          style={{ transform: `scaleX(${progress})` }}
          aria-hidden="true"
        />
      )}
      <header
        className={`nav ${scrolled ? "is-scrolled" : ""} ${
          open ? "is-open" : ""
        } ${variant === "app" ? "nav-app" : ""}`}
      >
        <div className="nav-inner">
          <Brand compact={variant === "app"} />

          {variant === "landing" ? (
            <nav className="nav-links" aria-label="Primary">
              {LINKS.map((link) => (
                <a href={link.href} key={link.key}>
                  {t(link.key)}
                </a>
              ))}
            </nav>
          ) : (
            <span className="nav-context">
              <span className="nav-context-dot" />
              {t("nav.studio")}
            </span>
          )}

          <div className="nav-actions">
            {variant === "landing" && (
              <form className="nav-import" onSubmit={submitVideoLink}>
                <Icon name="youtube" size={15} />
                <input
                  type="url"
                  value={videoLink}
                  onChange={(event) => setVideoLink(event.target.value)}
                  placeholder={t("nav.videoLinkPlaceholder")}
                  aria-label={t("nav.videoLink")}
                />
                <button
                  type="submit"
                  aria-label={t("nav.import")}
                  disabled={!videoLink.trim()}
                >
                  <Icon name="arrow" size={14} />
                </button>
              </form>
            )}
            {!authLoading &&
              (user ? (
                <div className="nav-user">
                  {user.picture && (
                    <img
                      className="nav-avatar"
                      src={user.picture}
                      alt=""
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <span className="nav-user-name">
                    {user.username ? `@${user.username}` : user.name || user.email}
                  </span>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => void logout()}
                  >
                    {t("auth.signOut")}
                  </button>
                </div>
              ) : configured ? (
                <a className="btn ghost nav-signin" href="/login">
                  {t("auth.signIn")}
                </a>
              ) : null)}

            <div className="lang-switch" role="group" aria-label="Language">
              <button
                type="button"
                className={lang === "en" ? "active" : ""}
                onClick={() => setLang("en")}
                aria-pressed={lang === "en"}
              >
                EN
              </button>
              <button
                type="button"
                className={lang === "id" ? "active" : ""}
                onClick={() => setLang("id")}
                aria-pressed={lang === "id"}
              >
                ID
              </button>
            </div>

            <button
              type="button"
              className="icon-btn"
              onClick={toggle}
              aria-label={t("nav.theme")}
              title={t("nav.theme")}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />
            </button>

            <a
              className="btn btn-primary nav-cta"
              href={variant === "landing" ? "/login?mode=signup" : "/"}
            >
              {variant === "landing" ? t("nav.freeSignup") : t("nav.backHome")}
              <Icon name="arrow" size={16} />
            </a>

            <button
              type="button"
              className="icon-btn nav-toggle"
              onClick={() => setOpen((value) => !value)}
              aria-label={open ? t("nav.closeMenu") : t("nav.openMenu")}
              aria-expanded={open}
            >
              <Icon name={open ? "close" : "menu"} size={19} />
            </button>
          </div>
        </div>

        {open && (
          <div className="mobile-menu">
            {variant === "landing" && (
              <form className="nav-import nav-import-mobile" onSubmit={submitVideoLink}>
                <Icon name="youtube" size={15} />
                <input
                  type="url"
                  value={videoLink}
                  onChange={(event) => setVideoLink(event.target.value)}
                  placeholder={t("nav.videoLinkPlaceholder")}
                  aria-label={t("nav.videoLink")}
                />
                <button
                  type="submit"
                  aria-label={t("nav.import")}
                  disabled={!videoLink.trim()}
                >
                  <Icon name="arrow" size={14} />
                </button>
              </form>
            )}
            {LINKS.map((link) => (
              <a
                href={`${prefix}${link.href}`}
                key={link.key}
                onClick={() => setOpen(false)}
              >
                {t(link.key)}
                <Icon name="arrow-up-right" size={15} />
              </a>
            ))}
            <a
              className="btn btn-primary mobile-menu-cta"
              href={variant === "landing" ? "/login?mode=signup" : "/"}
              onClick={() => setOpen(false)}
            >
              {variant === "landing" ? t("nav.freeSignup") : t("nav.backHome")}
              <Icon name="arrow" size={16} />
            </a>
            {!authLoading &&
              (user ? (
                <button
                  type="button"
                  className="btn ghost mobile-menu-cta"
                  onClick={() => {
                    setOpen(false);
                    void logout();
                  }}
                >
                  {t("auth.signOut")}
                </button>
              ) : configured ? (
                <a
                  className="btn ghost mobile-menu-cta"
                  href="/login"
                  onClick={() => setOpen(false)}
                >
                  {t("auth.signIn")}
                </a>
              ) : null)}
          </div>
        )}
      </header>
    </>
  );
}
