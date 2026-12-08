import { useLanguage } from "../hooks/useLanguage";

export default function Footer() {
  const { t } = useLanguage();
  return <footer>{t("footer.text")}</footer>;
}
