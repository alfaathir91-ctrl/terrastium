import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import Icon from "./Icon";
import type { IconName } from "./Icon";
import Reveal from "./Reveal";
import HeroDotGrid from "./HeroDotGrid";
import CursorRing from "./CursorRing";
import { TiltedGridHero, type TiltedGridImage } from "./ui/tilted-grid-hero";
import { queueVideoImport } from "../lib/importQueue";

const SHOWCASE_IMAGES: TiltedGridImage[] = [
  {
    src: "https://images.unsplash.com/photo-1590602847861-f357a9332bbc?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Close-up of a microphone on a boom arm",
  },
  {
    src: "https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Music studio with guitars, a mixing console, and purple lighting",
  },
  {
    src: "https://images.unsplash.com/photo-1589903308904-1010c2294adc?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Podcast microphone and headphones beside an editing timeline",
  },
  {
    src: "https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Stage microphone lit by warm concert lights",
  },
  {
    src: "https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Photographer on a mountain peak above the clouds",
  },
  {
    src: "https://images.unsplash.com/photo-1574717024653-61fd2cf4d44d?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Video editing timeline on a monitor",
  },
  {
    src: "https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Film clapperboard held up in a desert",
  },
  {
    src: "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Performer with a microphone in stage smoke",
  },
  {
    src: "https://images.unsplash.com/photo-1524253482453-3fed8d2fe12b?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Concert crowd filming with phones",
  },
  {
    src: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&crop=faces&w=720&h=405&q=70",
    alt: "Portrait of a man against a dark background",
  },
];

function HeroDemo() {
  const { t } = useLanguage();
  const captions = [
    t("landing.hero.demoCaption1"),
    t("landing.hero.demoCaption2"),
    t("landing.hero.demoCaption3"),
    t("landing.hero.demoCaption4"),
  ];
  const [index, setIndex] = React.useState(0);

  React.useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % captions.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [captions.length]);

  return (
    <div className="hero-demo">
      <div className="demo-card demo-card-main">
        <div className="demo-topbar">
          <span className="demo-live">
            <span className="demo-live-dot" />
            {t("landing.hero.demoLabel")}
          </span>
          <span className="demo-time mono">00:12</span>
        </div>

        <div className="reel">
          <div className="reel-scene">
            <span className="reel-orb reel-orb-one" />
            <span className="reel-orb reel-orb-two" />
            <span className="reel-grain" />
            <span className="reel-tag">
              <Icon name="sparkles" size={12} />
              HOOK
            </span>
            <p className="reel-caption">{captions[index]}</p>
            <div className="reel-footer">
              <span className="reel-wave" aria-hidden="true">
                {Array.from({ length: 22 }).map((_, i) => (
                  <i key={i} style={{ "--i": i } as React.CSSProperties} />
                ))}
              </span>
              <span className="reel-badge">9:16</span>
            </div>
          </div>
          <div className="reel-progress">
            <span style={{ width: `${((index + 1) / captions.length) * 100}%` }} />
          </div>
        </div>

        <div className="demo-footer">
          <span>
            <Icon name="scissors" size={14} />
            {t("landing.hero.demoCut")}
          </span>
          <span className="demo-dots" aria-hidden="true">
            <i className="active" />
            <i />
            <i />
          </span>
        </div>
      </div>

      <div className="float-card float-hook">
        <span className="float-icon float-icon-violet">
          <Icon name="sparkles" size={16} />
        </span>
        <div>
          <strong>{t("landing.hero.floatHook")}</strong>
          <span>{t("landing.hero.floatHookBody")}</span>
        </div>
        <span className="float-pulse" />
      </div>

      <div className="float-card float-vertical">
        <span className="float-icon float-icon-slate">
          <Icon name="film" size={16} />
        </span>
        <div>
          <strong>{t("landing.hero.demoReady")}</strong>
          <span>{t("landing.hero.demoReadyBody")}</span>
        </div>
        <span className="float-frame" aria-hidden="true">
          <i />
        </span>
      </div>

      <div className="float-card float-private">
        <Icon name="shield" size={14} />
        {t("landing.hero.demoPrivate")}
      </div>

      <div className="stage-ring stage-ring-one" aria-hidden="true" />
      <div className="stage-ring stage-ring-two" aria-hidden="true" />
    </div>
  );
}

type FeatureKind =
  | "moments"
  | "vertical"
  | "captions"
  | "settings"
  | "export";

const FEATURES: ReadonlyArray<{ kind: FeatureKind; icon: IconName; wide?: boolean }> = [
  { kind: "moments", icon: "sparkles", wide: true },
  { kind: "vertical", icon: "film" },
  { kind: "captions", icon: "captions" },
  { kind: "settings", icon: "settings" },
  { kind: "export", icon: "download" },
];

function FeatureVisual({ kind }: { kind: (typeof FEATURES)[number]["kind"] }) {
  if (kind === "moments") {
    return (
      <div className="bento-visual visual-moments" aria-hidden="true">
        <div className="mini-line">
          <span className="mini-time">00:02</span>
          <span>Most people think big change needs a big first step.</span>
        </div>
        <div className="mini-line mini-line-hot">
          <span className="mini-time">00:04</span>
          <span>But 1% better every day lasts much longer.</span>
          <span className="mini-cut">cut</span>
        </div>
        <div className="mini-line">
          <span className="mini-time">00:09</span>
          <span>Here is how to start.</span>
        </div>
      </div>
    );
  }
  if (kind === "vertical") {
    return (
      <div className="bento-visual visual-phone" aria-hidden="true">
        <div className="phone-shell">
          <span className="phone-notch" />
          <div className="phone-screen">
            <span className="phone-glow" />
            <span className="phone-caption">WAKE UP<br />15 MIN EARLIER</span>
            <span className="phone-play">
              <Icon name="play" size={14} />
            </span>
          </div>
        </div>
      </div>
    );
  }
  if (kind === "captions") {
    return (
      <div className="bento-visual visual-captions" aria-hidden="true">
        <span className="caption-chip caption-clean">Clean</span>
        <span className="caption-chip caption-bold">BOLD</span>
        <span className="caption-chip caption-box">Boxed</span>
        <span className="caption-chip caption-karaoke">karaoke</span>
      </div>
    );
  }
  if (kind === "settings") {
    return (
      <div className="bento-visual visual-settings" aria-hidden="true">
        <div className="mock-row">
          <span>Length</span>
          <b>15s</b>
        </div>
        <div className="mock-row">
          <span>Aspect</span>
          <b>9:16</b>
        </div>
        <div className="mock-row">
          <span>Captions</span>
          <b>Karaoke</b>
        </div>
      </div>
    );
  }
  if (kind === "export") {
    return (
      <div className="bento-visual visual-export" aria-hidden="true">
        <div className="export-row">
          <span>9:16 render</span>
          <b>100%</b>
        </div>
        <div className="export-track">
          <span />
        </div>
        <span className="export-ready">
          <Icon name="check" size={13} /> clip-ready.webm
        </span>
      </div>
    );
  }
  return null;
}

function ProcessSection() {
  const { t } = useLanguage();
  const [active, setActive] = React.useState(0);
  const stepRefs = React.useRef<Array<HTMLElement | null>>([]);

  React.useEffect(() => {
    const nodes = stepRefs.current.filter(Boolean) as HTMLElement[];
    if (!nodes.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const next = Number((entry.target as HTMLElement).dataset.step);
          if (Number.isFinite(next)) setActive(next);
        }
      },
      { rootMargin: "-38% 0px -46% 0px", threshold: 0 }
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  return (
    <section className="section process-section" id="how">
      <div className="shell">
        <div className="process-grid">
          <div className="process-sticky">
            <Reveal>
              <span className="eyebrow">{t("landing.process.eyebrow")}</span>
              <h2>{t("landing.process.title")}</h2>
              <p className="section-sub">{t("landing.process.body")}</p>
            </Reveal>

            <div className="process-visual" aria-hidden="true">
              <div className={`process-panel ${active === 0 ? "active" : ""}`}>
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
              </div>

              <div className={`process-panel ${active === 1 ? "active" : ""}`}>
                <div className="panel-cut">
                  {[1, 2, 3].map((n) => (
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
              </div>

              <div className={`process-panel ${active === 2 ? "active" : ""}`}>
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
              </div>
            </div>

            <div className="process-meter" aria-hidden="true">
              <span style={{ width: `${((active + 1) / 3) * 100}%` }} />
            </div>
          </div>

          <div className="process-steps">
            {[1, 2, 3].map((n, i) => (
              <article
                key={n}
                ref={(node) => {
                  stepRefs.current[i] = node;
                }}
                data-step={i}
                className={`process-step ${active === i ? "active" : ""}`}
              >
                <span className="process-step-num">
                  {t("landing.process.stepLabel")} 0{n}
                </span>
                <h3>{t(`landing.process.step${n}`)}</h3>
                <p>{t(`landing.process.step${n}Body`)}</p>
                <span className="process-step-line" />
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function PricingSection({ studioHref }: { studioHref: string }) {
  const { t } = useLanguage();
  const freeFeatures = [1, 2, 3, 4].map((n) => t(`landing.pricing.freeF${n}`));
  const proFeatures = [1, 2, 3, 4].map((n) => t(`landing.pricing.proF${n}`));

  const list = (items: string[]) => (
    <ul className="check-list">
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
        <Reveal className="section-head">
          <span className="eyebrow">
            <span className="eyebrow-dot" />
            {t("landing.pricing.eyebrow")}
          </span>
          <h2 id="pricing-title">{t("landing.pricing.title")}</h2>
          <p className="section-sub">{t("landing.pricing.body")}</p>
        </Reveal>

        <div className="pricing-grid">
          <Reveal as="article" className="pricing-card">
            <h3>{t("landing.pricing.freeName")}</h3>
            <p className="muted tiny">{t("landing.pricing.freeTagline")}</p>
            <div className="pricing-price">
              <span>{t("landing.pricing.freePrice")}</span>
              <small>{t("landing.pricing.freePeriod")}</small>
            </div>
            {list(freeFeatures)}
            <a className="btn btn-glass btn-lg pricing-cta" href={studioHref}>
              {t("landing.pricing.ctaFree")}
              <Icon name="arrow" size={16} />
            </a>
          </Reveal>

          <Reveal as="article" className="pricing-card pricing-card-pro" delay={120}>
            <span className="pricing-badge">{t("landing.pricing.proTag")}</span>
            <h3>{t("landing.pricing.proName")}</h3>
            <p className="muted tiny">{t("landing.pricing.proTagline")}</p>
            <div className="pricing-price">
              <span>{t("landing.pricing.proPrice")}</span>
              <small>{t("landing.pricing.proPeriod")}</small>
            </div>
            <p className="pricing-idr mono">{t("landing.pricing.proIdr")}</p>
            {list(proFeatures)}
            <button type="button" className="btn btn-primary btn-lg pricing-cta" disabled>
              {t("landing.pricing.ctaPro")}
            </button>
          </Reveal>
        </div>

        <Reveal>
          <p className="muted tiny pricing-note">{t("landing.pricing.note")}</p>
          <p className="muted tiny pricing-note">
            {t("landing.pricing.costHint")}
          </p>
        </Reveal>
      </div>
    </section>
  );
}

function ShowcaseSection() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const studioHref = user ? "/dashboard" : "/login?mode=signup";

  return (
    <section className="showcase-section" aria-labelledby="showcase-title">
      <div className="shell showcase-head">
        <Reveal>
          <span className="eyebrow">
            <span className="eyebrow-dot" />
            {t("landing.showcase.eyebrow")}
          </span>
          <h2 id="showcase-title">{t("landing.showcase.title")}</h2>
          <p className="section-sub">{t("landing.showcase.body")}</p>
        </Reveal>
      </div>

      <div className="showcase-stage">
        <TiltedGridHero
          images={SHOWCASE_IMAGES}
          speed={6.5}
          tileHeight={34}
          axis={52}
          gap={6}
          curve={76}
          fade={11}
          className="showcase-band"
        />
      </div>

      <div className="shell showcase-foot">
        <a className="btn btn-glass btn-lg" href={studioHref}>
          {t("landing.showcase.cta")}
          <Icon name="arrow" size={17} />
        </a>
        <span className="showcase-credit">
          {t("landing.showcase.credit")}{" "}
          <a href="https://unsplash.com" target="_blank" rel="noreferrer noopener">
            Unsplash
          </a>
        </span>
      </div>
    </section>
  );
}

function HeroLinkForm() {
  const { t } = useLanguage();
  const [value, setValue] = React.useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!value.trim()) return;
    queueVideoImport(value);
    window.location.href = "/dashboard";
  }

  return (
    <form className="hero-import" onSubmit={submit}>
      <span className="hero-import-icon" aria-hidden="true">
        <Icon name="youtube" size={18} />
      </span>
      <input
        type="url"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={t("landing.hero.linkPlaceholder")}
        aria-label={t("nav.videoLink")}
      />
      <button className="btn btn-primary" type="submit" disabled={!value.trim()}>
        {t("landing.hero.linkCta")}
        <Icon name="arrow" size={16} />
      </button>
    </form>
  );
}

const CLIP_SHOTS = [
  { score: 94, time: "00:32", captionKey: "landing.clips.caption1", style: "karaoke", face: "a" },
  { score: 88, time: "00:18", captionKey: "landing.clips.caption2", style: "boxed", face: "b" },
  { score: 81, time: "00:41", captionKey: "landing.clips.caption3", style: "clean", face: "c" },
];

function ClipWallSection() {
  const { t } = useLanguage();

  return (
    <section className="section clip-wall-section" aria-labelledby="clips-title">
      <div className="shell">
        <Reveal className="section-head clip-wall-head">
          <span className="eyebrow">
            <span className="eyebrow-dot" />
            {t("landing.clips.eyebrow")}
          </span>
          <h2 id="clips-title">{t("landing.clips.title")}</h2>
          <p className="section-sub">{t("landing.clips.body")}</p>
        </Reveal>

        <div className="clip-wall">
          {CLIP_SHOTS.map((clip, i) => (
            <Reveal
              as="article"
              className="clip-tile"
              delay={i * 80}
              key={clip.captionKey}
            >
              <div className={`clip-frame clip-frame-${clip.style}`}>
                <span className="clip-topbar mono">
                  <i />
                  REC
                  <b>9:16</b>
                </span>
                <span
                  className={`clip-person clip-person-${clip.face}`}
                  aria-hidden="true"
                >
                  <i className="clip-head" />
                  <i className="clip-shoulders" />
                </span>
                <span className="clip-crop" aria-hidden="true" />
                <span className="clip-caption">{t(clip.captionKey)}</span>
                <span className="clip-score">
                  <b>{clip.score}</b>
                  <small>{t("landing.clips.score")}</small>
                </span>
                <span className="clip-time mono">{clip.time}</span>
              </div>
              <div className="clip-meta">
                <span className="mono">{t("landing.clips.follow")}</span>
                <span className="clip-meta-dot" aria-hidden="true" />
                <span>{t("landing.clips.ready")}</span>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function TrackingSection() {
  const { t } = useLanguage();

  return (
    <section
      className="section tracking-section"
      aria-labelledby="tracking-title"
    >
      <div className="shell tracking-grid">
        <Reveal className="tracking-copy">
          <span className="eyebrow">{t("landing.tracking.eyebrow")}</span>
          <h2 id="tracking-title">{t("landing.tracking.title")}</h2>
          <p className="section-sub">{t("landing.tracking.body")}</p>
          <ul className="tracking-list">
            {[1, 2, 3].map((n) => (
              <li key={n}>
                <span className="tracking-num mono">0{n}</span>
                {t(`landing.tracking.point${n}`)}
              </li>
            ))}
          </ul>
        </Reveal>

        <Reveal className="tracking-visual-wrap" delay={120}>
          <div className="tracking-visual">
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
            <div className="tracking-transcript">
              {[1, 2, 3].map((n) => (
                <p key={n} className={n === 2 ? "active" : ""}>
                  <span className="mono">00:0{n * 2}</span>
                  {t(`landing.tracking.line${n}`)}
                </p>
              ))}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export default function Landing() {
  const { t } = useLanguage();
  const { user, loading: authLoading } = useAuth();
  const studioHref = user ? "/dashboard" : "/login?mode=signup";
  const [stickyDismissed, setStickyDismissed] = React.useState(() => {
    try {
      return localStorage.getItem("terrastium-sticky-dismissed") === "1";
    } catch {
      return false;
    }
  });
  const [stickyVisible, setStickyVisible] = React.useState(false);

  React.useEffect(() => {
    const onScroll = () => setStickyVisible(window.scrollY > 640);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Hide the sticky bar while the final CTA section is on screen so the
  // bar never covers the closing call-to-action.
  const [finalVisible, setFinalVisible] = React.useState(false);
  React.useEffect(() => {
    const target = document.querySelector(".final-section");
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => setFinalVisible(entries[0]?.isIntersecting ?? false),
      { threshold: 0.12 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  function dismissSticky() {
    setStickyDismissed(true);
    try {
      localStorage.setItem("terrastium-sticky-dismissed", "1");
    } catch {
      // dismissal only lasts this session if storage is unavailable
    }
  }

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

        <div className="shell hero-shell">
          <Reveal className="hero-copy">
            <h1>
              {t("landing.hero.titleA")}
              <br />
              <span className="hero-accent">{t("landing.hero.titleB")}</span>
            </h1>
            <p className="hero-sub">{t("landing.hero.subtitle")}</p>
            <HeroLinkForm />
            <div className="hero-actions">
              <a className="btn btn-primary btn-lg" href={studioHref}>
                {t("landing.hero.cta")}
                <Icon name="arrow" size={18} />
              </a>
              <a className="btn btn-glass btn-lg" href="#how">
                <Icon name="play" size={15} />
                {t("landing.hero.ctaSecondary")}
              </a>
            </div>
            <p className="muted tiny hero-micro">{t("landing.hero.micro")}</p>
          </Reveal>

          <Reveal className="hero-stage-wrap" delay={140}>
            <HeroDemo />
          </Reveal>
        </div>

      </section>

      <div className="ticker" aria-label={t("landing.ticker.label")}>
        <div className="ticker-track">
          {[0, 1].map((copy) => (
            <div className="ticker-set" key={copy} aria-hidden={copy === 1}>
              <span className="ticker-label">{t("landing.ticker.label")}</span>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <span className="ticker-item" key={n}>
                  <i />
                  {t(`landing.ticker.item${n}`)}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <section className="section promise-section" id="product">
        <div className="shell split">
          <Reveal className="split-copy">
            <span className="eyebrow">{t("landing.promise.eyebrow")}</span>
            <h2>{t("landing.promise.title")}</h2>
            <p className="section-sub">{t("landing.promise.body")}</p>
            <ul className="check-list">
              <li>
                <span className="check-icon">
                  <Icon name="check" size={14} />
                </span>
                {t("landing.promise.point1")}
              </li>
              <li>
                <span className="check-icon">
                  <Icon name="check" size={14} />
                </span>
                {t("landing.promise.point2")}
              </li>
              <li>
                <span className="check-icon">
                  <Icon name="check" size={14} />
                </span>
                {t("landing.promise.point3")}
              </li>
            </ul>
          </Reveal>

          <Reveal className="promise-visual-wrap" delay={120}>
            <div className="promise-visual">
              <div className="raw-card">
                <div className="raw-head">
                  <span className="raw-dot" />
                  <span className="mono">{t("landing.promise.longLabel")}</span>
                  <span className="raw-pill">{t("landing.promise.raw")}</span>
                </div>
                <div className="raw-wave" aria-hidden="true">
                  {Array.from({ length: 44 }).map((_, i) => (
                    <i key={i} style={{ "--i": i } as React.CSSProperties} />
                  ))}
                  <span className="raw-scan" />
                </div>
                <div className="raw-line" />
                <div className="raw-line raw-line-short" />
              </div>

              <div className="clip-fan">
                {[1, 2, 3].map((n, i) => (
                  <div className={`fan-card fan-card-${n}`} key={n}>
                    <span className="fan-top">
                      <span className="fan-num">0{n}</span>
                      <span className="mono">00:1{n}</span>
                    </span>
                    <strong>{t(`landing.promise.clip${n}`)}</strong>
                    <span className="fan-score">
                      <span style={{ width: `${88 - i * 6}%` }} />
                    </span>
                    <small>9:16 · {t("landing.promise.ready")}</small>
                  </div>
                ))}
              </div>
              <span className="promise-glow" aria-hidden="true" />
            </div>
          </Reveal>
        </div>
      </section>

      <section className="section features-section" id="features">
        <div className="shell">
          <Reveal className="section-head">
            <span className="eyebrow">{t("landing.features.eyebrow")}</span>
            <h2>{t("landing.features.title")}</h2>
            <p className="section-sub">{t("landing.features.body")}</p>
          </Reveal>

          <div className="bento-grid">
            {FEATURES.map((feature, i) => (
              <Reveal
                as="article"
                className={`bento-card bento-${feature.kind} ${
                  feature.wide ? "bento-wide" : ""
                }`}
                delay={i * 55}
                key={feature.kind}
              >
                <div className="bento-top">
                  <span className="bento-icon">
                    <Icon name={feature.icon} size={18} />
                  </span>
                  {feature.wide && <span className="bento-kicker">CORE</span>}
                </div>
                <h3>{t(`landing.features.${feature.kind}Title`)}</h3>
                <p>{t(`landing.features.${feature.kind}Body`)}</p>
                <FeatureVisual kind={feature.kind} />
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <PricingSection studioHref={studioHref} />

      <ProcessSection />

      <TrackingSection />

      <ClipWallSection />

      <ShowcaseSection />

      <section className="section faq-section" id="faq">
        <div className="shell faq-grid">
          <Reveal className="faq-copy">
            <span className="eyebrow">{t("landing.faq.eyebrow")}</span>
            <h2>{t("landing.faq.title")}</h2>
            <p className="section-sub">{t("landing.faq.body")}</p>
          </Reveal>

          <div className="faq-list">
            {[1, 2, 3, 4].map((n, i) => (
              <Reveal delay={i * 45} key={n}>
                <details className="faq-item" open={i === 0}>
                  <summary>
                    <span>{t(`landing.faq.q${n}`)}</span>
                    <span className="faq-icon">
                      <Icon name="plus" size={16} />
                    </span>
                  </summary>
                  <p>{t(`landing.faq.a${n}`)}</p>
                </details>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="section final-section">
        <div className="shell">
          <Reveal className="final-cta">
            <span className="final-orbit final-orbit-one" aria-hidden="true" />
            <span className="final-orbit final-orbit-two" aria-hidden="true" />
            <span className="eyebrow eyebrow-light">{t("landing.cta.eyebrow")}</span>
            <h2>{t("landing.cta.title")}</h2>
            <p>{t("landing.cta.body")}</p>
            <a className="btn btn-light btn-lg" href={studioHref}>
              {t("landing.cta.button")}
              <Icon name="arrow" size={18} />
            </a>
          </Reveal>
        </div>
      </section>

      {!authLoading && !user && stickyVisible && !stickyDismissed && !finalVisible && (
        <div className="sticky-cta" role="region" aria-label={t("landing.hero.stickyText")}>
          <p>{t("landing.hero.stickyText")}</p>
          <a className="btn btn-primary" href={studioHref}>
            {t("landing.hero.cta")}
            <Icon name="arrow" size={15} />
          </a>
          <button
            type="button"
            className="icon-btn sticky-cta-close"
            onClick={dismissSticky}
            aria-label={t("landing.hero.stickyClose")}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
    </main>
  );
}
