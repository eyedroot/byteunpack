import { describe, expect, it } from "vitest";
import { localeCatalogs, normalizeLanguage, resolveLocale } from "./i18n";

describe("app language", () => {
  it("preserves a supported choice and defaults old settings to English", () => {
    expect(normalizeLanguage("ar")).toBe("ar");
    expect(normalizeLanguage("system")).toBe("system");
    expect(resolveLocale(normalizeLanguage(undefined), ["ko-KR"])).toBe("en");
    expect(normalizeLanguage("unknown")).toBe("en");
    expect(resolveLocale("ja", ["ko-KR"])).toBe("ja");
  });

  it("respects the order of system languages and both Chinese scripts", () => {
    expect(resolveLocale("system", ["de-DE", "ko-KR", "en-US"])).toBe("ko");
    expect(resolveLocale("system", ["zh-CN"])).toBe("zh-Hans");
    expect(resolveLocale("system", ["zh-HK"])).toBe("zh-Hant");
    expect(resolveLocale("system", ["zh-Hant-US"])).toBe("zh-Hant");
    expect(resolveLocale("system", ["ar-AE"])).toBe("ar");
    expect(resolveLocale("system", ["invalid tag", "fr-FR"])).toBe("en");
  });

  it("keeps translated message sets aligned and preserves their interpolation fields", () => {
    const messageKeys = Object.keys(localeCatalogs.ko.messages).sort();
    expect(messageKeys.length).toBeGreaterThan(0);
    const fields = (text: string) => text.match(/\{[a-zA-Z][a-zA-Z0-9]*\}/g)?.sort() ?? [];
    for (const [locale, catalog] of Object.entries(localeCatalogs)) {
      expect(catalog.direction).toBe(locale === "ar" ? "rtl" : "ltr");
      expect(Object.keys(catalog.messages).sort(), locale).toEqual(locale === "en" ? [] : messageKeys);
      for (const [message, translation] of Object.entries(catalog.messages)) {
        expect(fields(translation), `${locale} ${message}`).toEqual(fields(message));
      }
    }
  });
});
