import { useEffect, useState } from "react";
import CodeMirror, { type ReactCodeMirrorProps } from "@uiw/react-codemirror";
import { setDiagnostics } from "@codemirror/lint";
import type { EditorView } from "@codemirror/view";
import type { EditorSessions } from "./editor-session";
import { editorDiagnostics } from "./runner-editor";
import { useEditorLocalization } from "./editor-search";
import type { RunnerDiagnostic } from "./runner-diagnostics";

type WorkspaceEditorProps = ReactCodeMirrorProps & {
  sessions: EditorSessions;
  sessionKey: string;
  diagnostics?: readonly RunnerDiagnostic[];
};

export function WorkspaceEditor({
  sessions,
  sessionKey,
  value = "",
  onUpdate,
  onCreateEditor,
  diagnostics,
  extensions = [],
  ...props
}: WorkspaceEditorProps) {
  const [initialState] = useState(() => sessions.restore(sessionKey, value));
  const [view, setView] = useState<EditorView>();
  const localization = useEditorLocalization();
  useEffect(() => {
    if (!view || diagnostics === undefined || view.state.doc.toString() !== value) return;
    view.dispatch(setDiagnostics(view.state, editorDiagnostics(view.state, diagnostics)));
  }, [view, value, diagnostics]);
  return (
    <CodeMirror
      {...props}
      extensions={[...extensions, ...localization]}
      value={value}
      initialState={initialState}
      onCreateEditor={(created, state) => {
        setView(created);
        onCreateEditor?.(created, state);
      }}
      onUpdate={(update) => {
        if (update.docChanged || update.selectionSet) {
          sessions.save(sessionKey, update.state);
        }
        onUpdate?.(update);
      }}
    />
  );
}
