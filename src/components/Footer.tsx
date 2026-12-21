import Brand from "./Brand";
import Icon from "./Icon";
import { useLanguage } from "../hooks/useLanguage";

type Props = {
  compact?: boolean;
};

export default function Footer({ compact = false }: Props) {
  const { t } = useLanguage();
  const year = new Date().getFullYear();

  if (compact) {
    return (
      <footer className="footer footer-compact">
        <div className="shell footer-compact-inner">
          <Brand compact />
          <span className="muted tiny">
            © {year} Terrastium. {t("footer.rights")}
          </span>
        </div>
      </footer>
    );
  }

  return (
    <footer className="footer">
      <div className="shell">
        <div className="footer-main">
          <div className="footer-brand">
            <Brand />
            <p>{t("footer.tagline")}</p>
          </div>

          <div className="footer-links">
            <div>
              <span className="footer-heading">{t("footer.product")}</span>
              <a href="#product">{t("nav.product")}</a>
              <a href="#features">{t("nav.features")}</a>
              <a href="#how">{t("nav.how")}</a>
              <a href="#pricing">{t("nav.pricing")}</a>
            </div>
            <div>
              <span className="footer-heading">{t("footer.studio")}</span>
              <a href="/dashboard">{t("nav.dashboard")}</a>
              <a href="#faq">{t("nav.faq")}</a>
            </div>
          </div>
        </div>

        <div className="footer-bottom">
          <span>
            © {year} Terrastium. {t("footer.rights")}
          </span>
          <a className="footer-top" href="#top">
            {t("footer.backToTop")}
            <Icon name="arrow" size={13} />
          </a>
        </div>
      </div>
    </footer>
  );
}
