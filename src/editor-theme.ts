import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const highlights = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.string, color: "var(--code-string)" },
    { tag: [tags.propertyName, tags.attributeName, tags.tagName], color: "var(--code-key)" },
    {
      tag: [tags.number, tags.integer, tags.float],
      color: "var(--code-number)",
    },
    {
      tag: [tags.keyword, tags.bool, tags.null, tags.atom],
      color: "var(--code-keyword)",
    },
    { tag: [tags.comment, tags.meta], color: "var(--faint)" },
    {
      tag: [tags.punctuation, tags.bracket, tags.operator],
      color: "var(--muted)",
    },
    { tag: tags.invalid, color: "var(--error)" },
  ]),
);

function editorTheme(dark: boolean): Extension {
  return [
    EditorView.theme(
      {
        "&": { color: "var(--text)", backgroundColor: "var(--editor)" },
        ".cm-content": { caretColor: "var(--text)" },
        ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--text)" },
        "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
          { backgroundColor: "var(--editor-selection)" },
        ".cm-matchingBracket": { backgroundColor: "var(--editor-selection)" },
        ".cm-panel": {
          backgroundColor: "var(--surface)",
          color: "var(--text)",
          borderColor: "var(--line)",
        },
        ".cm-textfield, .cm-button": {
          backgroundImage: "none",
          backgroundColor: "var(--panel)",
          color: "var(--text)",
          borderColor: "var(--line)",
        },
        ".cm-searchMatch, .cm-searchMatch.cm-searchMatch-selected": {
          backgroundColor: "var(--editor-selection)",
          outline: "1px solid var(--accent)",
        },
      },
      { dark },
    ),
    highlights,
  ];
}

export const editorThemes = {
  light: editorTheme(false),
  dark: editorTheme(true),
};
