import { useMemo } from "react";
import { searchKeymap } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { useI18n } from "./i18n";

const editorPhrases = [
  "Find", "Replace", "next", "previous", "all", "match case", "regexp", "by word",
  "replace", "replace all", "close", "Go to line", "go", "current match", "on line",
  "replaced match on line $", "replaced $ matches", "Diagnostics", "No diagnostics", "Control character",
];

export function useEditorLocalization() {
  const { t, direction } = useI18n();
  return useMemo(() => [
    EditorView.editorAttributes.of({ dir: "ltr" }),
    EditorView.theme({ ".cm-panels": { direction } }),
    EditorState.phrases.of(Object.fromEntries(editorPhrases.map((phrase) => [phrase, t(phrase)]))),
  ], [direction, t]);
}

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
