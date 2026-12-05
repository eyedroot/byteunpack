import { historyField } from "@codemirror/commands";
import type { EditorState } from "@codemirror/state";

const fields = { history: historyField };

export class EditorSessions {
  private readonly sessions = new Map<string, EditorState>();

  save(key: string, state: EditorState): void {
    this.sessions.set(key, state);
  }

  restore(key: string, document: string) {
    const session = this.sessions.get(key);
    if (!session || session.doc.toString() !== document) return undefined;
    return { json: session.toJSON(fields), fields };
  }

  retainTabs(ids: ReadonlySet<string>): void {
    for (const key of this.sessions.keys()) {
      if (!ids.has(key.split("/")[1])) this.sessions.delete(key);
    }
  }
}
