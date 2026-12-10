import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bindingFromEvent,
  defaultShortcuts,
  displayShortcut,
  findShortcutAction,
  nativeShortcut,
  normalizeShortcuts,
  shortcutDefinitions,
  validateShortcut,
} from "./shortcuts";

function event(
  code: string,
  modifiers: Partial<
    Pick<
      KeyboardEvent,
      "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing"
    >
  > = {},
) {
  return {
    code,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    ...modifiers,
  };
}

describe("keyboard shortcuts", () => {
  beforeEach(() => vi.stubGlobal("navigator", { platform: "MacIntel" }));
  afterEach(() => vi.unstubAllGlobals());

  it("preserves the existing tab and split defaults and round-trips the global shortcut", () => {
    expect(
      findShortcutAction(
        defaultShortcuts,
        event("BracketRight", { metaKey: true, shiftKey: true }),
      ),
    ).toBe("nextTab");
    expect(
      findShortcutAction(
        defaultShortcuts,
        event("BracketLeft", { metaKey: true, shiftKey: true }),
      ),
    ).toBe("previousTab");
    expect(
      findShortcutAction(defaultShortcuts, event("Digit2", { metaKey: true })),
    ).toBe("splitHorizontal");
    expect(
      findShortcutAction(defaultShortcuts, event("Digit3", { metaKey: true })),
    ).toBe("splitVertical");
    expect(nativeShortcut(defaultShortcuts.showApp)).toBe("Super+Shift+KeyU");
    expect(displayShortcut(defaultShortcuts.showApp)).toBe("⌘ ⇧ U");
  });

  it("opens editor groups in either direction and respects earlier custom bindings", () => {
    expect(
      findShortcutAction(
        defaultShortcuts,
        event("Backslash", { metaKey: true }),
      ),
    ).toBe("splitGroupRight");
    expect(
      findShortcutAction(
        defaultShortcuts,
        event("Backslash", { metaKey: true, altKey: true }),
      ),
    ).toBe("splitGroupDown");
    const restored = normalizeShortcuts({ compareTabs: "Meta+Backslash" });
    expect(restored.compareTabs).toBe("Meta+Backslash");
    expect(restored.splitGroupRight).toBeNull();
  });

  it("uses Control on Windows while keeping saved Command defaults portable", () => {
    vi.stubGlobal("navigator", { platform: "Win32" });
    expect(findShortcutAction(defaultShortcuts, event("KeyK", { ctrlKey: true }))).toBe("toolSearch");
    expect(findShortcutAction(defaultShortcuts, event("Tab", { ctrlKey: true }))).toBe("nextTab");
    expect(displayShortcut(defaultShortcuts.toolSearch)).toBe("Ctrl+K");
    expect(nativeShortcut(defaultShortcuts.showApp)).toBe("Ctrl+Shift+KeyU");
    expect(validateShortcut("renameTab", "Ctrl+KeyK", defaultShortcuts)).toContain("Find tools");
    expect(validateShortcut("renameTab", "Ctrl+KeyC", defaultShortcuts)).toContain("Windows");
    expect(normalizeShortcuts({ renameTab: "Ctrl+KeyK" }).renameTab).toBeNull();
  });

  it("accepts modifier combinations and ignores IME, lone modifiers and ordinary typing", () => {
    expect(
      bindingFromEvent(
        event("KeyK", { metaKey: true, altKey: true, shiftKey: true }),
      ),
    ).toBe("Meta+Alt+Shift+KeyK");
    expect(bindingFromEvent(event("KeyK"))).toBeNull();
    expect(bindingFromEvent(event("KeyK", { shiftKey: true }))).toBeNull();
    expect(bindingFromEvent(event("MetaLeft", { metaKey: true }))).toBeNull();
    expect(
      bindingFromEvent(event("KeyK", { metaKey: true, isComposing: true })),
    ).toBeNull();
    expect(bindingFromEvent(event("F7"))).toBe("F7");
  });

  it("rejects duplicate, reserved and malformed shortcuts while allowing clear", () => {
    expect(
      validateShortcut("renameTab", defaultShortcuts.newTab, defaultShortcuts),
    ).toContain("New tab");
    expect(
      validateShortcut("renameTab", "Meta+KeyC", defaultShortcuts),
    ).toContain("macOS");
    expect(
      validateShortcut("renameTab", "Meta+Shift+KeyZ", defaultShortcuts),
    ).toContain("macOS");
    expect(
      validateShortcut("renameTab", "KeyA", defaultShortcuts),
    ).not.toBeNull();
    expect(validateShortcut("renameTab", null, defaultShortcuts)).toBeNull();
    expect(
      validateShortcut("renameTab", "Meta+Alt+KeyR", defaultShortcuts),
    ).toBeNull();
    expect(validateShortcut("showApp", "F13", defaultShortcuts)).toContain(
      "global",
    );
    expect(validateShortcut("renameTab", "F13", defaultShortcuts)).toBeNull();
    expect(normalizeShortcuts({ showApp: "F13" }).showApp).toBe(
      defaultShortcuts.showApp,
    );
  });

  it("merges old and partial settings without reassigning an explicitly unbound action", () => {
    const map = normalizeShortcuts({
      newTab: "Meta+Alt+KeyN",
      renameTab: null,
      extra: "Meta+KeyX",
    });
    expect(map.newTab).toBe("Meta+Alt+KeyN");
    expect(map.renameTab).toBeNull();
    expect(map.closeTab).toBe(defaultShortcuts.closeTab);
    expect(Object.keys(map)).toHaveLength(shortcutDefinitions.length);
    expect(normalizeShortcuts({ showApp: "Meta+KeyC" }).showApp).toBe(
      defaultShortcuts.showApp,
    );
    expect(
      normalizeShortcuts({ newTab: defaultShortcuts.closeTab }).closeTab,
    ).toBeNull();
  });

  it("supports fallback keys until customized and always prioritizes explicit bindings", () => {
    expect(
      findShortcutAction(defaultShortcuts, event("Tab", { ctrlKey: true })),
    ).toBe("nextTab");
    expect(
      findShortcutAction(
        defaultShortcuts,
        event("Tab", { ctrlKey: true, shiftKey: true }),
      ),
    ).toBe("previousTab");
    expect(
      findShortcutAction(
        defaultShortcuts,
        event("Equal", { metaKey: true, shiftKey: true }),
      ),
    ).toBe("increaseFont");
    const edited = {
      ...defaultShortcuts,
      nextTab: "Alt+ArrowRight",
      renameTab: "Ctrl+Tab",
    };
    expect(findShortcutAction(edited, event("Tab", { ctrlKey: true }))).toBe(
      "renameTab",
    );
    expect(
      findShortcutAction(
        { ...defaultShortcuts, nextTab: "Alt+ArrowRight" },
        event("Tab", { ctrlKey: true }),
      ),
    ).toBeUndefined();
  });
});
