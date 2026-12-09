import React from "react";
import en from "../i18n/en.json";
import id from "../i18n/id.json";

export type Lang = "en" | "id";

const LANG_KEY = "terrastium-lang";
let cachedLang: Lang | null = null;
const listeners = new Set<() => void>();

function readLang(): Lang {
  if (cachedLang) return cachedLang;
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === "en" || saved === "id") {
      cachedLang = saved;
    } else {
      cachedLang = navigator.language.startsWith("id") ? "id" : "en";
    }
  } catch {
    cachedLang = "en";
  }
  return cachedLang;
}

function subscribeLang(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== LANG_KEY) return;
    cachedLang =
      event.newValue === "en" || event.newValue === "id" ? event.newValue : null;
    listeners.forEach((listener) => listener());
  });
}

export function useLanguage() {
  const lang = React.useSyncExternalStore(subscribeLang, readLang, readLang);

  React.useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const t = (key: string, params?: Record<string, string | number>) => {
    const dict = (lang === "en" ? en : id) as Record<string, unknown>;
    const parts = key.split(".");
    let value: unknown = dict;
    for (const p of parts) {
      if (value == null || typeof value !== "object") return key;
      value = (value as Record<string, unknown>)[p];
    }
    if (typeof value !== "string") return key;
    if (!params) return value;
    return value.replace(/\{(\w+)\}/g, (match, name) =>
      name in params ? String(params[name]) : match
    );
  };

  return {
    lang,
    setLang: (next: Lang) => {
      cachedLang = next;
      try {
        localStorage.setItem(LANG_KEY, next);
      } catch {
        // Storage can be unavailable; the in-memory value still applies.
      }
      listeners.forEach((listener) => listener());
    },
    t,
  };
}
