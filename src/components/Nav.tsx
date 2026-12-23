import React from "react";
import { flushSync } from "react-dom";
import Brand from "./Brand";
import Icon from "./Icon";
import { useLanguage } from "../hooks/useLanguage";
import { useTheme } from "../hooks/useTheme";
import { useAuth } from "../hooks/useAuth";
import { queueVideoImport } from "../lib/importQueue";
import { prefersReducedMotion, useSlidingIndicator } from "./fx";

type Props = {
  variant?: "landing" | "app";
};

const LINKS = [
  { href: "#product", key: "nav.product" },
  { href: "#features", key: "nav.features" },
  { href: "#how", key: "nav.how" },
  { href: "#pricing", key: "nav.pricing" },
  { href: "#faq", key: "nav.faq" },
];

export default function Nav({ variant = "landing" }: Props) {
  const { t, lang, setLang } = useLanguage();
  const { theme, toggle } = useTheme();
  const { user, configured, signups, loading: authLoading } = useAuth();
  const [scrolled, setScrolled] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [active, setActive] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [videoLink, setVideoLink] = React.useState("");
  const headerRef = React.useRef<HTMLElement | null>(null);
  const linksRef = useSlidingIndicator<HTMLElement>(
    "a.is-active",
    `${active}:${lang}`
  );

  // The new theme opens as a circle from the button, where supported.
  function toggleTheme(event: React.MouseEvent<HTMLButtonElement>) {
    const doc = document as Document & {
      startViewTransition?: (update: () => void) => { ready: Promise<void> };
    };
    if (!doc.startViewTransition || prefersReducedMotion()) {
      toggle();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );
    const transition = doc.startViewTransition(() => flushSync(toggle));
    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${radius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 620,
            easing: "cubic-bezier(0.65, 0, 0.35, 1)",
            pseudoElement: "::view-transition-new(root)",
          }
        );
      })
      .catch(() => {
        // The theme already changed; only the animation was skipped.
      });
  }

  function submitVideoLink(event: React.FormEvent) {
    event.preventDefault();
    const value = videoLink.trim();
    if (!value) return;
    queueVideoImport(value);
    window.location.href = "/dashboard";
  }

  React.useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setScrolled(window.scrollY > 12);
      setProgress(max > 0 ? Math.min(1, window.scrollY / max) : 0);
      if (variant !== "landing") return;
      // Scroll-spy: the last section whose top passed the probe wins.
      const probe = window.scrollY + window.innerHeight * 0.38;
      let current = "";
      for (const link of LINKS) {
        const el = document.getElementById(link.href.slice(1));
        if (!el) continue;
        const top = el.getBoundingClientRect().top + window.scrollY;
        if (top <= probe) current = link.href;
      }
      setActive(current);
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
  }, [variant]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const desktop = window.matchMedia("(min-width: 1100px)");
    const onBreakpoint = () => {
      if (desktop.matches) setOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    desktop.addEventListener("change", onBreakpoint);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      desktop.removeEventListener("change", onBreakpoint);
    };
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
      {variant === "landing" && (
        <a className="skip-link" href="#product">
          {t("nav.skip")}
        </a>
      )}
      <header
        ref={headerRef}
        className={`nav ${scrolled ? "is-scrolled" : ""} ${
          open ? "is-open" : ""
        } ${variant === "app" ? "nav-app" : ""}`}
      >
        <div className="nav-inner">
          <Brand compact={variant === "app"} />

          {variant === "landing" ? (
            <nav className="nav-links" aria-label="Primary" ref={linksRef}>
              {LINKS.map((link) => (
                <a
                  href={link.href}
                  key={link.key}
                  className={active === link.href ? "is-active" : ""}
                  aria-current={active === link.href ? "location" : undefined}
                >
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
                  autoComplete="off"
                  inputMode="url"
                  spellCheck={false}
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
                  {user.plan === "ultra" && (
                    <span className="nav-plan">PRO</span>
                  )}
                </div>
              ) : configured && signups ? (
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
              onClick={toggleTheme}
              aria-label={t("nav.theme")}
              title={t("nav.theme")}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />
            </button>

            {variant === "landing" && (
              <a
                className="btn btn-primary nav-cta"
                href={user ? "/dashboard" : signups ? "/login?mode=signup" : "/login"}
              >
                {user
                  ? t("nav.dashboard")
                  : signups
                    ? t("nav.freeSignup")
                    : t("auth.signIn")}
                <Icon name="arrow" size={16} />
              </a>
            )}

            <button
              type="button"
              className="icon-btn nav-toggle"
              onClick={() => setOpen((value) => !value)}
              aria-label={open ? t("nav.closeMenu") : t("nav.openMenu")}
              aria-expanded={open}
              aria-controls="primary-menu"
            >
              <Icon name={open ? "close" : "menu"} size={19} />
            </button>
          </div>
        </div>

        {open && (
          <div className="mobile-menu" id="primary-menu">
            {variant === "landing" && (
              <form className="nav-import nav-import-mobile" onSubmit={submitVideoLink}>
                <Icon name="youtube" size={15} />
                <input
                  type="url"
                  value={videoLink}
                  onChange={(event) => setVideoLink(event.target.value)}
                  placeholder={t("nav.videoLinkPlaceholder")}
                  aria-label={t("nav.videoLink")}
                  autoComplete="off"
                  inputMode="url"
                  spellCheck={false}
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
                className={active === link.href ? "is-active" : ""}
                aria-current={active === link.href ? "location" : undefined}
                onClick={() => setOpen(false)}
              >
                {t(link.key)}
                <Icon name="arrow-up-right" size={15} />
              </a>
            ))}
            {variant === "landing" && (
              <a
                className="btn btn-primary mobile-menu-cta"
                href={user ? "/dashboard" : signups ? "/login?mode=signup" : "/login"}
                onClick={() => setOpen(false)}
              >
                {user
                  ? t("nav.dashboard")
                  : signups
                    ? t("nav.freeSignup")
                    : t("auth.signIn")}
                <Icon name="arrow" size={16} />
              </a>
            )}
            {!authLoading && !user && configured && signups && (
              <a
                className="btn ghost mobile-menu-cta"
                href="/login"
                onClick={() => setOpen(false)}
              >
                {t("auth.signIn")}
              </a>
            )}
          </div>
        )}
      </header>
    </>
  );
}
