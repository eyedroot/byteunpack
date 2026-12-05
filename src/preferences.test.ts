import { describe, expect, it } from "vitest";
import {
  defaultPreferences,
  editorFontCss,
  fontIsAvailable,
  normalizePreferences,
  paletteForTheme,
} from "./preferences";
import { defaultShortcuts } from "./shortcuts";

describe("appearance preferences", () => {
  it("retains custom font families and safely quotes them for CSS", () => {
    const family = 'My "Developer" Font';
    expect(normalizePreferences({ fontFamily: family }).fontFamily).toBe(
      family,
    );
    expect(editorFontCss(family)).toBe('"My \\"Developer\\" Font", monospace');
    expect(normalizePreferences({ fontFamily: "   " }).fontFamily).toBe(
      "system",
    );
    expect(editorFontCss("menlo")).toBe('"Menlo", monospace');
  });
  it("upgrades saved preferences without changing the existing appearance", () => {
    const saved = normalizePreferences({
      theme: "dark",
      fontSize: 17,
      autoRun: false,
    });
    expect(saved).toMatchObject({
      theme: "dark",
      lightTheme: "paper",
      darkTheme: "graphite",
      fontSize: 17,
      autoRun: false,
    });
  });

  it("keeps separate light and dark choices and rejects unsupported values", () => {
    const saved = normalizePreferences({
      theme: "system",
      lightTheme: "sand",
      darkTheme: "forest",
    });
    expect(paletteForTheme(saved, "light")).toBe("sand");
    expect(paletteForTheme(saved, "dark")).toBe("forest");
    const invalid = normalizePreferences({
      lightTheme: "forest",
      darkTheme: "paper",
    });
    expect(invalid.lightTheme).toBe(defaultPreferences.lightTheme);
    expect(invalid.darkTheme).toBe(defaultPreferences.darkTheme);
  });
});

describe("shortcut preferences", () => {
  it("adds defaults to existing settings without changing other preferences", () => {
    const saved = normalizePreferences({ theme: "light", fontSize: 16 });
    expect(saved.shortcuts).toEqual(defaultShortcuts);
    expect(saved.theme).toBe("light");
    expect(saved.fontSize).toBe(16);
  });

  it("preserves assigned and intentionally cleared shortcuts", () => {
    const saved = normalizePreferences({
      shortcuts: {
        ...defaultShortcuts,
        newTab: "Meta+Alt+KeyN",
        compareTabs: null,
      },
    });
    expect(saved.shortcuts.newTab).toBe("Meta+Alt+KeyN");
    expect(saved.shortcuts.compareTabs).toBeNull();
  });
});

describe("installed font detection", () => {
  it("detects a font matching one generic fallback using the other fallback", () => {
    const measure = (family: string, fallback: string) =>
      family ? 100 : fallback === "monospace" ? 100 : 120;
    expect(fontIsAvailable("Test Mono", measure)).toBe(true);
  });

  it("rejects an unavailable family when both fallback metrics are unchanged", () => {
    const measure = (_family: string, fallback: string) =>
      fallback === "monospace" ? 100 : 120;
    expect(fontIsAvailable("Missing", measure)).toBe(false);
  });
});

describe("font data decoding", () => {
  it("accepts ordinary font bytes and rejects excessive or malformed payloads", async () => {
    const { decodeFontBytes } = await import("./preferences");
    expect(Array.from(decodeFontBytes(btoa("font")))).toEqual([
      102, 111, 110, 116,
    ]);
    expect(() => decodeFontBytes("!")).toThrow();
    expect(() =>
      decodeFontBytes("A".repeat(Math.ceil((16 * 1024 * 1024) / 3) * 4 + 4)),
    ).toThrow("too large");
  });
});
