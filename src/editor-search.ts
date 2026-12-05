import { searchKeymap } from "@codemirror/search";
import { EditorView, keymap } from "@codemirror/view";

// The app owns the configurable find commands. Keep the editor's search panel and editing keys.
export const editorSearchKeys = keymap.of(
  searchKeymap.filter(
    ({ key }) => key !== "Mod-f" && key !== "Mod-g" && key !== "F3",
  ),
);

export function focusedWorkspaceEditor(): EditorView | null {
  const active = document.activeElement?.closest(".main .cm-editor");
  if (active instanceof HTMLElement) return EditorView.findFromDOM(active);
  const group = document.querySelector(".workspace-group.is-active");
  const editors = (group ?? document).querySelectorAll<HTMLElement>(
    ".main .cm-editor",
  );
  const visible = Array.from(editors).find(
    (editor) => editor.getClientRects().length > 0,
  );
  return visible ? EditorView.findFromDOM(visible) : null;
}
