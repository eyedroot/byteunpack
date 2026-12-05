import { history, historyField, undo } from "@codemirror/commands";
import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { EditorSessions } from "./editor-session";

describe("editor sessions", () => {
  it("restores document, caret and undo history for a matching tab and tool", () => {
    const store = new EditorSessions();
    const original = EditorState.create({
      doc: "abc",
      extensions: [history()],
    });
    const edited = original.update({
      changes: { from: 3, insert: "d" },
      selection: EditorSelection.cursor(2),
    }).state;
    store.save("group-1/tab-1/json/input", edited);
    const snapshot = store.restore("group-1/tab-1/json/input", "abcd")!;
    let restored = EditorState.fromJSON(
      snapshot.json,
      { extensions: [history()] },
      snapshot.fields,
    );
    expect(restored.selection.main.head).toBe(2);
    expect(restored.field(historyField)).toBeDefined();
    expect(
      undo({
        state: restored,
        dispatch: (transaction) => {
          restored = transaction.state;
        },
      }),
    ).toBe(true);
    expect(restored.doc.toString()).toBe("abc");
  });

  it("discards stale history when another view has changed the shared document", () => {
    const store = new EditorSessions();
    const state = EditorState.create({
      doc: "before",
      extensions: [history()],
    });
    store.save("group-1/tab-1/json/input", state);
    expect(store.restore("group-1/tab-1/json/input", "after")).toBeUndefined();
    expect(store.restore("group-2/tab-1/json/input", "before")).toBeUndefined();
    store.retainTabs(new Set());
    expect(store.restore("group-1/tab-1/json/input", "before")).toBeUndefined();
  });
});
