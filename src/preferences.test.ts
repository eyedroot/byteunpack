import { describe, expect, it } from "vitest";
import {
  defaultPreferences,
  normalizePreferences,
  paletteForTheme,
} from "./preferences";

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
