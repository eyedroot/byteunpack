import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { AVAILABLE_UPDATE_KEY, useAutomaticUpdates, type UpdateResult } from "./preferences";

export function useUpdateOffer(enabled: boolean) {
  const automaticUpdate = useAutomaticUpdates(enabled);
  const [update, setUpdate] = useState<UpdateResult | null>(null);
  const [updateOpen, setUpdateOpen] = useState(false);
  const replaceOffer = useCallback((offer: UpdateResult | null) => {
    try {
      localStorage.setItem(AVAILABLE_UPDATE_KEY, JSON.stringify(offer));
    } catch {}
    setUpdate(offer);
    if (!offer) setUpdateOpen(false);
  }, []);

  useEffect(() => {
    if (automaticUpdate === undefined) return;
    setUpdate(automaticUpdate);
    setUpdateOpen(automaticUpdate !== null);
  }, [automaticUpdate]);

  useEffect(() => {
    let active = true;
    const unlisten = listen<UpdateResult>("update-checked", ({ payload }) => {
      if (!active) return;
      if (payload.updateAvailable) {
        setUpdate(payload);
        setUpdateOpen(true);
      } else {
        setUpdate(null);
        setUpdateOpen(false);
      }
    });
    return () => {
      active = false;
      void unlisten.then((dispose) => dispose()).catch(() => {});
    };
  }, []);

  return { update, updateOpen, setUpdateOpen, replaceOffer };
}
