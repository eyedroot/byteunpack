import { describe, expect, it, vi } from "vitest";
import {
  applyShortcutChange,
  restoreDefaultShortcuts,
} from "./shortcut-settings";
import { defaultShortcuts, nativeShortcut } from "./shortcuts";

describe("saving shortcut preferences", () => {
  it("rejects an existing shortcut without changing preferences", async () => {
    const native = vi.fn();
    await expect(
      applyShortcutChange(
        defaultShortcuts,
        "newTab",
        defaultShortcuts.toolSearch,
        native,
      ),
    ).rejects.toThrow();
    expect(native).not.toHaveBeenCalled();
    expect(defaultShortcuts.newTab).toBe("Meta+KeyT");
  });

  it("registers a changed global shortcut before returning it", async () => {
    const native = vi.fn().mockResolvedValue(undefined);
    const updated = await applyShortcutChange(
      defaultShortcuts,
      "showApp",
      "Meta+Shift+KeyY",
      native,
    );
    expect(native).toHaveBeenCalledWith(nativeShortcut("Meta+Shift+KeyY"));
    expect(updated.showApp).toBe("Meta+Shift+KeyY");
    expect(defaultShortcuts.showApp).toBe("Meta+Shift+KeyU");
  });

  it("propagates OS registration failure without accepting the new binding", async () => {
    const native = vi.fn().mockRejectedValue(new Error("already in use"));
    await expect(
      applyShortcutChange(
        defaultShortcuts,
        "showApp",
        "Meta+Shift+KeyY",
        native,
      ),
    ).rejects.toThrow("already in use");
    expect(defaultShortcuts.showApp).toBe("Meta+Shift+KeyU");
  });

  it("resets custom and unassigned bindings after restoring the global shortcut", async () => {
    const native = vi.fn().mockResolvedValue(undefined);
    const restored = await restoreDefaultShortcuts(native);
    expect(native).toHaveBeenCalledWith(
      nativeShortcut(defaultShortcuts.showApp),
    );
    expect(restored).toEqual(defaultShortcuts);
    expect(restored.compareTabs).toBeNull();
  });

  it("does not return reset shortcuts when restoring the global shortcut fails", async () => {
    const native = vi.fn().mockRejectedValue(new Error("already in use"));
    await expect(restoreDefaultShortcuts(native)).rejects.toThrow(
      "already in use",
    );
  });

  it("checks OS registration even when recording the existing global shortcut", async () => {
    const native = vi.fn().mockRejectedValue(new Error("already in use"));
    await expect(
      applyShortcutChange(
        defaultShortcuts,
        "showApp",
        defaultShortcuts.showApp,
        native,
      ),
    ).rejects.toThrow("already in use");
  });
});
