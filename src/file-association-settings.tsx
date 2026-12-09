import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "./design-system/components";

type FileAssociation = {
  id: string;
  extensions: string[];
  name: string;
  defaultApp: string | null;
  isDefault: boolean;
  canSetDefault: boolean;
};

export function FileAssociationSettings() {
  const [associations, setAssociations] = useState<FileAssociation[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const request = useRef(0);
  const changing = useRef(false);
  const mounted = useRef(false);

  const refresh = useCallback(async () => {
    const revision = ++request.current;
    setLoading(true);
    try {
      const rows = await invoke<FileAssociation[]>("list_default_file_apps");
      if (mounted.current && revision === request.current) setAssociations(rows);
    } catch (reason) {
      if (mounted.current && revision === request.current) setError(String(reason));
    } finally {
      if (mounted.current && revision === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const onFocus = () => {
      if (!changing.current) void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      mounted.current = false;
      request.current++;
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  async function setDefault(id: string) {
    if (changing.current) return;
    changing.current = true;
    setPending(id);
    setError("");
    try {
      await invoke("set_default_file_app", { id });
    } catch (reason) {
      if (mounted.current) setError(String(reason));
    } finally {
      if (mounted.current) await refresh();
      changing.current = false;
      if (mounted.current) setPending(null);
    }
  }

  return (
    <section className="preferences-section" aria-labelledby="file-associations-title">
      <h2 id="file-associations-title">File Associations</h2>
      {error && <p className="file-associations-error" role="alert">{error}</p>}
      {associations === null ? (
        <div className="file-associations-feedback">
          {loading && <span role="status">Checking default apps…</span>}
          {!loading && <Button variant="outlined" onClick={() => { setError(""); void refresh(); }}>Retry</Button>}
        </div>
      ) : associations.length === 0 ? (
        <p role="status">File associations are unavailable on this platform.</p>
      ) : (
        <div className="file-associations-list">
          {associations.map((association) => (
            <div className="preferences-row" key={association.id}>
              <span>
                <strong>{association.name} <span className="file-associations-extensions">{association.extensions.join(", ")}</span></strong>
                <small>Default app {association.defaultApp ?? "Not set"}</small>
              </span>
              <Button
                variant="outlined"
                aria-label={association.isDefault ? `${association.name} uses ByteUnpack by default` : `Make ByteUnpack the default for ${association.name}`}
                disabled={association.isDefault || !association.canSetDefault || pending !== null}
                onClick={() => void setDefault(association.id)}
              >
                {association.isDefault ? "Default" : pending === association.id ? "Setting…" : "Make Default"}
              </Button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
