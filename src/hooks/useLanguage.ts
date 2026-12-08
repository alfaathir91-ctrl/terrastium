import React from "react";
import en from "../i18n/en.json";
import id from "../i18n/id.json";

export type Lang = "en" | "id";

export function useLanguage() {
  const [lang, setLang] = React.useState<Lang>(() => {
    const saved = localStorage.getItem("terrastium-lang");
    if (saved === "en" || saved === "id") return saved;
    return navigator.language.startsWith("id") ? "id" : "en";
  });

  const t = (key: string) => {
    const dict = (lang === "en" ? en : id) as Record<string, unknown>;
    const parts = key.split(".");
    let value: unknown = dict;
    for (const p of parts) {
      if (value == null || typeof value !== "object") return key;
      value = (value as Record<string, unknown>)[p];
    }
    return typeof value === "string" ? value : key;
  };

  return {
    lang,
    setLang: (l: Lang) => {
      localStorage.setItem("terrastium-lang", l);
      setLang(l);
    },
    t,
  };
}
