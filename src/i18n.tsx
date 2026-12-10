import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import en from "./locales/en.json";
import ko from "./locales/ko.json";
import ja from "./locales/ja.json";
import zhHans from "./locales/zh-Hans.json";
import zhHant from "./locales/zh-Hant.json";
import ar from "./locales/ar.json";

export const localeCatalogs = { en, ko, ja, "zh-Hans": zhHans, "zh-Hant": zhHant, ar };
export type Locale = keyof typeof localeCatalogs;
export type LanguagePreference = "system" | Locale;
export const defaultLanguage = "en" satisfies Locale;

export const languageOptions: readonly { value: LanguagePreference; label: string }[] = [
  { value: "system", label: "System" },
  ...(Object.keys(localeCatalogs) as Locale[]).map((locale) => ({
    value: locale,
    label: localeCatalogs[locale].label,
  })),
];

function isLocale(value: string): value is Locale {
  return Object.hasOwn(localeCatalogs, value);
}

export function normalizeLanguage(value: unknown): LanguagePreference {
  if (value === "system") return value;
  return typeof value === "string" && isLocale(value) ? value : defaultLanguage;
}

export function resolveLocale(preference: LanguagePreference, systemLanguages: readonly string[]): Locale {
  if (preference !== "system") return preference;
  for (const tag of systemLanguages) {
    try {
      const locale = new Intl.Locale(tag);
      if (isLocale(locale.baseName)) return locale.baseName;
      if (locale.language === "zh") return locale.maximize().script === "Hant" ? "zh-Hant" : "zh-Hans";
      if (isLocale(locale.language)) return locale.language;
    } catch {
      // Ignore malformed system language tags and consider the next choice.
    }
  }
  return defaultLanguage;
}

type Values = Record<string, string | number>;

function makeI18n(locale: Locale) {
  const catalog = localeCatalogs[locale];
  const direction = catalog.direction === "rtl" ? "rtl" : "ltr";
  const messages: Readonly<Record<string, string>> = catalog.messages;
  const numberFormat = new Intl.NumberFormat(locale);
  function t(message: string, values?: Values): string {
    const template = Object.hasOwn(messages, message) ? messages[message] : message;
    if (!values) return template;
    return template.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (placeholder, key: string) => {
      if (!Object.hasOwn(values, key)) return placeholder;
      const value = values[key];
      if (typeof value === "number") return numberFormat.format(value);
      return direction === "rtl" ? `\u2068${value}\u2069` : value;
    });
  }
  return { locale, direction, t, formatNumber: numberFormat.format };
}

function readSystemLanguages() {
  return navigator.languages.length ? navigator.languages : [navigator.language];
}

const LocaleContext = createContext(makeI18n(defaultLanguage));

export function LocaleProvider({ preference, children }: { preference: LanguagePreference; children: ReactNode }) {
  const [systemLanguages, setSystemLanguages] = useState(readSystemLanguages);
  const locale = resolveLocale(preference, systemLanguages);
  const i18n = useMemo(() => makeI18n(locale), [locale]);

  useLayoutEffect(() => {
    const refresh = () => setSystemLanguages(readSystemLanguages());
    window.addEventListener("languagechange", refresh);
    return () => window.removeEventListener("languagechange", refresh);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = i18n.direction;
  }, [locale, i18n.direction]);

  useEffect(() => {
    if (isTauri()) void invoke("set_native_language", { locale }).catch(() => {});
  }, [locale]);

  return <LocaleContext.Provider value={i18n}>{children}</LocaleContext.Provider>;
}

export function useI18n() {
  return useContext(LocaleContext);
}
