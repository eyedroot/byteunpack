import { useState } from "react";
import CodeMirror, { type ReactCodeMirrorProps } from "@uiw/react-codemirror";
import type { EditorSessions } from "./editor-session";

type WorkspaceEditorProps = ReactCodeMirrorProps & {
  sessions: EditorSessions;
  sessionKey: string;
};

export function WorkspaceEditor({
  sessions,
  sessionKey,
  value = "",
  onUpdate,
  ...props
}: WorkspaceEditorProps) {
  const [initialState] = useState(() => sessions.restore(sessionKey, value));
  return (
    <CodeMirror
      {...props}
      value={value}
      initialState={initialState}
      onUpdate={(update) => {
        if (update.docChanged || update.selectionSet) {
          sessions.save(sessionKey, update.state);
        }
        onUpdate?.(update);
      }}
    />
  );
}
