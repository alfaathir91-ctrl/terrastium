import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import Icon from "./Icon";
import Reveal from "./Reveal";
import HeroDotGrid from "./HeroDotGrid";
import CursorRing from "./CursorRing";
import HeroTimeline from "./HeroTimeline";
import ImportConsole from "./ImportConsole";
import CaptionDemo from "./CaptionDemo";
import { BorderBeam, SplitText } from "./fx";
import { openPage } from "../lib/appRoute";
import { loadGenSettings, saveGenSettings } from "../lib/genSettings";
import { queueFileImport, queueVideoImport } from "../lib/importQueue";

/** The studio's own import console, usable before the studio is open. */
function HeroConsole() {
  const { t } = useLanguage();
  const { user, loading } = useAuth();
  const [settings, setSettings] = React.useState(loadGenSettings);
  const [link, setLink] = React.useState("");
  // A picked file cannot survive signing in, so sign-in comes first.
  const blocked = !loading && !user;

  return (
    <ImportConsole
      settings={settings}
      onSettings={(next) => {
        setSettings(next);
        saveGenSettings(next);
      }}
      onFile={(file) => {
        queueFileImport(file);
        openPage("/dashboard");
      }}
      onLink={(url) => {
        queueVideoImport(url);
        openPage("/dashboard");
      }}
      link={link}
      onLinkChange={setLink}
      onBlocked={
        blocked
          ? () => {
              window.location.href = "/login?next=/dashboard";
            }
          : undefined
      }
      hint={blocked ? t("console.signInHint") : t("console.hint")}
    />
  );
}

function StepVisual({ step }: { step: number }) {
  const { t } = useLanguage();
  if (step === 1) {
    return (
      <div className="panel-read">
        <span className="panel-file">
          <Icon name="film" size={18} />
          <span>
            <b>recording-01.mp4</b>
            <small>01:12:40 · audio only</small>
          </span>
        </span>
        <div className="panel-wave">
          {Array.from({ length: 34 }).map((_, i) => (
            <i key={i} style={{ "--i": i } as React.CSSProperties} />
          ))}
          <span className="panel-scan" />
        </div>
        <span className="panel-status">
          <span className="demo-live-dot" />
          {t("landing.process.visual1")}
        </span>
      </div>
    );
  }
  if (step === 2) {
    return (
      <div className="panel-cut">
        {[1, 2].map((n) => (
          <span className="panel-clip" key={n}>
            <span className="panel-clip-thumb">
              <i />
            </span>
            <span>
              <b>{t(`landing.promise.clip${n}`)}</b>
              <small>00:1{n} · 9:16</small>
            </span>
            <span className="panel-clip-score">{90 - n * 4}</span>
          </span>
        ))}
        <span className="panel-status">
          <Icon name="scissors" size={13} />
          {t("landing.process.visual2")}
        </span>
      </div>
    );
  }
  return (
    <div className="panel-export">
      <div className="panel-export-phone">
        <span className="phone-notch" />
        <div className="panel-export-screen">
          <span className="phone-glow" />
          <span className="phone-caption">SMALL CHANGE.<br />CALMER DAY.</span>
        </div>
      </div>
      <div className="panel-export-meta">
        <span>
          <Icon name="download" size={15} />
          9:16 · MP4
        </span>
        <div className="export-track">
          <span />
        </div>
        <small>{t("landing.process.visual3")}</small>
      </div>
    </div>
  );
}

function PricingSection({
  studioHref,
  signups,
}: {
  studioHref: string;
  signups: boolean;
}) {
  const { t } = useLanguage();
  const freeFeatures = [1, 2, 3, 4].map((n) => t(`landing.pricing.freeF${n}`));

  const list = (items: string[], className = "") => (
    <ul className={`check-list ${className}`.trim()}>
      {items.map((item) => (
        <li key={item}>
          <span className="check-icon">
            <Icon name="check" size={14} />
          </span>
          {item}
        </li>
      ))}
    </ul>
  );

  return (
    <section className="section pricing-section" id="pricing" aria-labelledby="pricing-title">
      <div className="shell">
        <Reveal className="section-head pricing-head">
          <h2 id="pricing-title">{t("landing.pricing.title")}</h2>
          <p className="section-sub">{t("landing.pricing.body")}</p>
        </Reveal>

        <div className="pricing-grid pricing-grid-single">
          <Reveal as="article" className="pricing-card pricing-card-free">
            <BorderBeam />
            <div className="pricing-card-head">
              <div className="pricing-card-title">
                <span className="pricing-badge mono">
                  {t("landing.pricing.freeBadge")}
                </span>
                <h3>{t("landing.pricing.freeName")}</h3>
                <p className="muted tiny">{t("landing.pricing.freeTagline")}</p>
              </div>
              <div className="pricing-price">
                <span>{t("landing.pricing.freePrice")}</span>
                <small>{t("landing.pricing.freePeriod")}</small>
              </div>
            </div>

            {list(freeFeatures, "pricing-features")}

            <div className="pricing-foot">
              <a className="btn btn-primary btn-lg pricing-cta" href={studioHref}>
                {signups ? t("landing.pricing.ctaFree") : t("auth.signIn")}
                <Icon name="arrow" size={16} />
              </a>
              <span className="pricing-no-card">
                <Icon name="shield" size={14} />
                {t("landing.pricing.noCard")}
              </span>
            </div>
          </Reveal>
        </div>

        <Reveal>
          <p className="muted tiny pricing-note">
            {t("landing.pricing.costHint")}
          </p>
        </Reveal>
      </div>
    </section>
  );
}

export default function Landing() {
  const { t } = useLanguage();
  const { user, signups } = useAuth();
  const studioHref = user
    ? "/dashboard"
    : signups
      ? "/login?mode=signup"
      : "/login";

  function onHeroPointer(event: React.PointerEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    event.currentTarget.style.setProperty("--mx", x.toFixed(3));
    event.currentTarget.style.setProperty("--my", y.toFixed(3));
  }

  function onHeroLeave(event: React.PointerEvent<HTMLElement>) {
    event.currentTarget.style.setProperty("--mx", "0");
    event.currentTarget.style.setProperty("--my", "0");
  }

  return (
    <main className="landing">
      <CursorRing />
      <section
        className="hero"
        id="top"
        onPointerMove={onHeroPointer}
        onPointerLeave={onHeroLeave}
      >
        <div className="hero-bg" aria-hidden="true">
          <span className="orb orb-a" />
          <span className="orb orb-b" />
          <span className="orb orb-c" />
          <span className="hero-grid" />
          <HeroDotGrid />
        </div>

        <div className="shell hero-split">
          <div className="hero-copy">
            <h1>
              <SplitText text={t("landing.hero.titleA")} />
              <br />
              <SplitText
                className="hero-accent"
                text={t("landing.hero.titleB")}
                start={t("landing.hero.titleA").split(" ").length}
              />
            </h1>
            <p className="hero-sub">{t("landing.hero.subtitle")}</p>
            <ul className="hero-facts">
              {[1, 2, 3].map((n) => (
                <li key={n}>
                  <Icon name="check" size={15} />
                  {t(`landing.hero.fact${n}`)}
                </li>
              ))}
            </ul>
            <a className="hero-more" href="#how">
              {t("landing.hero.ctaSecondary")}
              <Icon name="chevron-down" size={16} />
            </a>
          </div>
          <HeroConsole />
        </div>
      </section>

      <section className="section how-section" id="how" aria-labelledby="how-title">
        <div className="shell">
          <div className="how-head">
            <Reveal className="section-head">
              <h2 id="how-title">{t("landing.process.title")}</h2>
              <p className="section-sub">{t("landing.process.body")}</p>
            </Reveal>
            <HeroTimeline />
          </div>
          <ol className="how-steps">
            {[1, 2, 3].map((n) => (
              <li key={n}>
                <div className="how-visual" aria-hidden="true">
                  <StepVisual step={n} />
                </div>
                <h3>
                  <span>{n}</span>
                  {t(`landing.process.step${n}`)}
                </h3>
                <p>{t(`landing.process.step${n}Body`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section features-section" id="features" aria-labelledby="features-title">
        <div className="shell">
          <Reveal className="section-head">
            <h2 id="features-title">{t("landing.features.title")}</h2>
            <p className="section-sub">{t("landing.features.body")}</p>
          </Reveal>

          <CaptionDemo />

          <div className="follow-demo">
            <div className="follow-visual">
            <div className="tracking-frame" aria-hidden="true">
              <span className="tracking-grid-bg" />
              <span className="tracking-face tracking-face-1">
                <i />
              </span>
              <span className="tracking-face tracking-face-2">
                <i />
              </span>
              <span className="tracking-face tracking-face-3">
                <i />
              </span>
              <span className="tracking-crop" />
              <span className="tracking-hud mono">
                {t("landing.tracking.hud")}
              </span>
              <span className="tracking-time mono">00:04:12</span>
            </div>
            </div>
            <div className="follow-copy">
              <h3>{t("landing.tracking.title")}</h3>
              <p>{t("landing.tracking.body")}</p>
            </div>
          </div>

          <dl className="feature-rows">
            {["moments", "export", "settings"].map((key) => (
              <div key={key}>
                <dt>{t(`landing.features.${key}Title`)}</dt>
                <dd>{t(`landing.features.${key}Body`)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <PricingSection studioHref={studioHref} signups={signups} />

      <section className="section faq-section" id="faq" aria-labelledby="faq-title">
        <div className="shell faq-grid">
          <Reveal className="faq-copy">
            <h2 id="faq-title">{t("landing.faq.title")}</h2>
            <p className="section-sub">{t("landing.faq.body")}</p>
          </Reveal>

          <div className="faq-list">
            {[1, 2, 3, 4].map((n, i) => (
              <details className="faq-item" open={i === 0} key={n}>
                <summary>
                  <span className="faq-question">{t(`landing.faq.q${n}`)}</span>
                  <span className="faq-icon">
                    <Icon name="plus" size={16} />
                  </span>
                </summary>
                <p>{t(`landing.faq.a${n}`)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="section final-section">
        <div className="shell">
          <Reveal className="final-cta">
            <BorderBeam />
            <span className="final-orbit final-orbit-one" aria-hidden="true" />
            <span className="final-orbit final-orbit-two" aria-hidden="true" />
            <h2>{t("landing.cta.title")}</h2>
            <p>{t("landing.cta.body")}</p>
            <a className="btn btn-light btn-lg" href={user ? "#top" : studioHref}>
              {user ? t("console.pick") : t("landing.cta.button")}
              <Icon name="arrow" size={18} />
            </a>
          </Reveal>
        </div>
      </section>
    </main>
  );
}
