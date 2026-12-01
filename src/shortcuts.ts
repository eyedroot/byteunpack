export type ShortcutAction =
  | "showApp"
  | "toolSearch"
  | "settings"
  | "runTool"
  | "newTab"
  | "closeTab"
  | "nextTab"
  | "previousTab"
  | "renameTab"
  | "findInEditor"
  | "findNext"
  | "findPrevious"
  | "pasteInput"
  | "copyOutput"
  | "saveOutput"
  | "openFile"
  | "singlePane"
  | "splitHorizontal"
  | "splitVertical"
  | "compareTabs"
  | "swapComparison"
  | "toggleDiff"
  | "increaseFont"
  | "decreaseFont"
  | "resetFont";

export type ShortcutBindings = Record<ShortcutAction, string | null>;

type ShortcutDefinition = {
  id: ShortcutAction;
  label: string;
  group: string;
  defaultBinding: string | null;
  scope: "app" | "global";
};

export const shortcutDefinitions: readonly ShortcutDefinition[] = [
  {
    id: "showApp",
    label: "Open ByteUnpack",
    group: "Application",
    defaultBinding: "Meta+Shift+KeyU",
    scope: "global",
  },
  {
    id: "toolSearch",
    label: "Find tools and commands",
    group: "Application",
    defaultBinding: "Meta+KeyK",
    scope: "app",
  },
  {
    id: "settings",
    label: "Open settings",
    group: "Application",
    defaultBinding: "Meta+Comma",
    scope: "app",
  },
  {
    id: "runTool",
    label: "Run tool",
    group: "Tools",
    defaultBinding: "Meta+Enter",
    scope: "app",
  },
  {
    id: "pasteInput",
    label: "Paste input",
    group: "Tools",
    defaultBinding: "Meta+Shift+KeyV",
    scope: "app",
  },
  {
    id: "copyOutput",
    label: "Copy output",
    group: "Tools",
    defaultBinding: "Meta+Shift+KeyC",
    scope: "app",
  },
  {
    id: "saveOutput",
    label: "Save output",
    group: "Tools",
    defaultBinding: "Meta+KeyS",
    scope: "app",
  },
  {
    id: "openFile",
    label: "Open file",
    group: "Tools",
    defaultBinding: "Meta+KeyO",
    scope: "app",
  },
  {
    id: "newTab",
    label: "New tab",
    group: "Tabs",
    defaultBinding: "Meta+KeyT",
    scope: "app",
  },
  {
    id: "closeTab",
    label: "Close tab",
    group: "Tabs",
    defaultBinding: "Meta+KeyW",
    scope: "app",
  },
  {
    id: "previousTab",
    label: "Previous tab",
    group: "Tabs",
    defaultBinding: "Meta+Shift+BracketLeft",
    scope: "app",
  },
  {
    id: "nextTab",
    label: "Next tab",
    group: "Tabs",
    defaultBinding: "Meta+Shift+BracketRight",
    scope: "app",
  },
  {
    id: "renameTab",
    label: "Rename tab",
    group: "Tabs",
    defaultBinding: null,
    scope: "app",
  },
  {
    id: "findInEditor",
    label: "Find in editor",
    group: "Editing",
    defaultBinding: "Meta+KeyF",
    scope: "app",
  },
  {
    id: "findNext",
    label: "Find next",
    group: "Editing",
    defaultBinding: "Meta+KeyG",
    scope: "app",
  },
  {
    id: "findPrevious",
    label: "Find previous",
    group: "Editing",
    defaultBinding: "Meta+Shift+KeyG",
    scope: "app",
  },
  {
    id: "singlePane",
    label: "Single pane",
    group: "Layout",
    defaultBinding: "Meta+Digit1",
    scope: "app",
  },
  {
    id: "splitHorizontal",
    label: "Split side by side",
    group: "Layout",
    defaultBinding: "Meta+Digit2",
    scope: "app",
  },
  {
    id: "splitVertical",
    label: "Split top and bottom",
    group: "Layout",
    defaultBinding: "Meta+Digit3",
    scope: "app",
  },
  {
    id: "compareTabs",
    label: "Compare tabs",
    group: "Layout",
    defaultBinding: null,
    scope: "app",
  },
  {
    id: "swapComparison",
    label: "Swap comparison panes",
    group: "Layout",
    defaultBinding: null,
    scope: "app",
  },
  {
    id: "toggleDiff",
    label: "Show or hide diff",
    group: "Layout",
    defaultBinding: null,
    scope: "app",
  },
  {
    id: "increaseFont",
    label: "Increase editor font size",
    group: "Appearance",
    defaultBinding: "Meta+Equal",
    scope: "app",
  },
  {
    id: "decreaseFont",
    label: "Decrease editor font size",
    group: "Appearance",
    defaultBinding: "Meta+Minus",
    scope: "app",
  },
  {
    id: "resetFont",
    label: "Reset editor font size",
    group: "Appearance",
    defaultBinding: "Meta+Digit0",
    scope: "app",
  },
];

export const defaultShortcuts: ShortcutBindings = Object.fromEntries(
  shortcutDefinitions.map(({ id, defaultBinding }) => [id, defaultBinding]),
) as ShortcutBindings;

// Store modifiers in this order followed by the physical KeyboardEvent.code.
const modifierOrder = ["Meta", "Ctrl", "Alt", "Shift"] as const;
const keyCodes = new Set([
  ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => `Key${letter}`),
  ...Array.from("0123456789", (digit) => `Digit${digit}`),
  ...Array.from({ length: 19 }, (_, index) => `F${index + 1}`),
  "Enter",
  "NumpadEnter",
  "Space",
  "Tab",
  "Backspace",
  "Delete",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Comma",
  "Period",
  "Slash",
  "Backslash",
  "Backquote",
  "Semicolon",
  "Quote",
  "BracketLeft",
  "BracketRight",
  "Minus",
  "Equal",
]);

const reserved = new Set([
  ...[
    "KeyQ",
    "KeyH",
    "KeyM",
    "KeyC",
    "KeyV",
    "KeyX",
    "KeyA",
    "KeyZ",
    "Tab",
    "Space",
    "Backquote",
  ].map((code) => `Meta+${code}`),
  "Meta+Shift+KeyZ",
  "Meta+Alt+KeyH",
  "Meta+Ctrl+Space",
  "Meta+Shift+Digit3",
  "Meta+Shift+Digit4",
  "Meta+Shift+Digit5",
  "Ctrl+Alt+Escape",
  "Meta+Ctrl+KeyF",
]);

function canonical(binding: string): string | null {
  const parts = binding.split("+");
  const code = parts.pop();
  if (!code || !keyCodes.has(code)) return null;
  const modifiers = new Set(parts);
  if (
    parts.length !== modifiers.size ||
    parts.some(
      (part) => !modifierOrder.includes(part as (typeof modifierOrder)[number]),
    )
  )
    return null;
  const active = modifierOrder.filter((modifier) => modifiers.has(modifier));
  if (
    !active.some((modifier) => modifier !== "Shift") &&
    !/^F(?:[1-9]|1[0-9])$/.test(code)
  )
    return null;
  return [...active, code].join("+");
}

export function bindingFromEvent(
  event: Pick<
    KeyboardEvent,
    "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing"
  >,
): string | null {
  if (event.isComposing || !keyCodes.has(event.code)) return null;
  return canonical(
    [
      ...(event.metaKey ? ["Meta"] : []),
      ...(event.ctrlKey ? ["Ctrl"] : []),
      ...(event.altKey ? ["Alt"] : []),
      ...(event.shiftKey ? ["Shift"] : []),
      event.code,
    ].join("+"),
  );
}

const keyNames: Record<string, string> = {
  Enter: "↵",
  NumpadEnter: "⌤",
  Tab: "⇥",
  Space: "Space",
  Backspace: "⌫",
  Delete: "⌦",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Backquote: "`",
  Semicolon: ";",
  Quote: "'",
  Minus: "−",
  Equal: "=",
};
const modifierSymbols: Record<string, string> = {
  Meta: "⌘",
  Ctrl: "⌃",
  Alt: "⌥",
  Shift: "⇧",
};

export function displayShortcut(binding: string | null): string {
  if (!binding) return "";
  const parts = binding.split("+");
  const code = parts.pop()!;
  const key = keyNames[code] ?? code.replace(/^Key|^Digit/, "");
  return [...parts.map((part) => modifierSymbols[part] ?? part), key].join(" ");
}

const aliases: Partial<Record<ShortcutAction, string[]>> = {
  nextTab: ["Ctrl+Tab"],
  previousTab: ["Ctrl+Shift+Tab"],
  increaseFont: ["Meta+Shift+Equal"],
};

export function findShortcutAction(
  bindings: ShortcutBindings,
  event: Pick<
    KeyboardEvent,
    "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing"
  >,
): ShortcutAction | undefined {
  const binding = bindingFromEvent(event);
  if (!binding) return undefined;
  const direct = shortcutDefinitions.find(({ id }) => bindings[id] === binding);
  if (direct) return direct.id;
  return shortcutDefinitions.find(
    ({ id, defaultBinding }) =>
      defaultBinding !== null &&
      bindings[id] === defaultBinding &&
      aliases[id]?.includes(binding),
  )?.id;
}

export function validateShortcut(
  action: ShortcutAction,
  binding: string | null,
  bindings: ShortcutBindings,
): string | null {
  if (binding === null) return null;
  const normalized = canonical(binding);
  if (!normalized || normalized !== binding)
    return "Choose a supported key combination.";
  if (
    action === "showApp" &&
    !binding.split("+").some((part) => ["Meta", "Ctrl", "Alt"].includes(part))
  )
    return "The global shortcut needs Command, Control, or Option.";
  if (reserved.has(binding))
    return "This shortcut is used by macOS or text editing.";
  const duplicate = shortcutDefinitions.find(
    ({ id }) => id !== action && bindings[id] === binding,
  );
  return duplicate ? `Already assigned to ${duplicate.label}.` : null;
}

export function normalizeShortcuts(value: unknown): ShortcutBindings {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { ...defaultShortcuts };
  const source = value as Record<string, unknown>;
  const result = { ...defaultShortcuts };
  for (const { id } of shortcutDefinitions) {
    if (!Object.prototype.hasOwnProperty.call(source, id)) continue;
    const candidate = source[id];
    if (candidate === null) {
      result[id] = null;
    } else if (typeof candidate === "string") {
      const normalized = canonical(candidate);
      if (
        normalized &&
        !reserved.has(normalized) &&
        (id !== "showApp" ||
          normalized
            .split("+")
            .some((part) => ["Meta", "Ctrl", "Alt"].includes(part)))
      )
        result[id] = normalized;
    }
  }

  // Keep a complete, non-conflicting map if stored preferences were edited externally.
  const claimed = new Set<string>();
  for (const { id } of shortcutDefinitions) {
    const current = result[id];
    if (current && claimed.has(current)) result[id] = null;
    else if (current) claimed.add(current);
  }
  return result;
}

export function nativeShortcut(binding: string | null): string | null {
  if (!binding) return null;
  const normalized = canonical(binding);
  if (!normalized) return null;
  return normalized
    .split("+")
    .map((part) => (part === "Meta" ? "Super" : part))
    .join("+");
}
