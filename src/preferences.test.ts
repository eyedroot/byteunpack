import { describe, expect, it } from "vitest";
import {
  defaultPreferences,
  normalizePreferences,
  paletteForTheme,
} from "./preferences";
import { defaultShortcuts } from "./shortcuts";

describe("appearance preferences", () => {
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
