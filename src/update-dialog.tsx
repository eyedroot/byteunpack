import { Channel, invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { Button } from "./design-system/components";
import type { UpdateResult } from "./preferences";
import { useI18n } from "./i18n";
import "./update-dialog.css";

type Progress = { downloaded: number; total: number | null };
type Stage = "available" | "downloading" | "ready" | "installing" | "installed";
type DownloadResult =
  | { status: "canceled" }
  | { status: "changed"; update: UpdateResult | null }
  | { status: "ready" };

const titles: Record<Stage, string> = {
  available: "ByteUnpack update available",
  downloading: "Downloading ByteUnpack",
  ready: "Ready to install",
  installing: "Installing update",
  installed: "Update installed",
};

const descriptions: Record<Stage, string> = {
  available: "ByteUnpack will ask before restarting.",
  downloading: "You can cancel before installation.",
  ready: "Save any tab content you want to keep before restarting.",
  installing: "ByteUnpack will restart when installation finishes.",
  installed: "Quit and reopen ByteUnpack to finish the update.",
};

export function UpdateDialog({
  update,
  onClose,
  beforeInstall,
  onOfferChanged,
}: {
  update: UpdateResult;
  onClose: () => void;
  beforeInstall: () => Promise<void>;
  onOfferChanged: (offer: UpdateResult | null) => void;
}) {
  const { t, formatNumber } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<string | null>(null);
  const [acceptedOffer, setAcceptedOffer] = useState(update);
  const [stage, setStage] = useState<Stage>("available");
  const offer = stage === "available" ? update : acceptedOffer;
  const [progress, setProgress] = useState<Progress>({ downloaded: 0, total: null });
  const [error, setError] = useState("");
  const [canceling, setCanceling] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      const requestId = request.current;
      request.current = null;
      if (requestId) void invoke("cancel_update", { requestId }).catch(() => {});
    };
  }, []);

  async function cancel() {
    if (canceling || stage === "installing") return;
    const requestId = request.current;
    if (requestId) {
      setCanceling(true);
      try {
        await invoke("cancel_update", { requestId });
        request.current = null;
      } catch (reason) {
        setError(String(reason));
        setCanceling(false);
        return;
      }
    }
    onClose();
  }

  async function download() {
    if (!offer.latest || request.current) return;
    setError("");
    setProgress({ downloaded: 0, total: null });
    setAcceptedOffer(offer);
    setStage("downloading");
    const requestId = crypto.getRandomValues(new Uint32Array(4)).join("-");
    request.current = requestId;
    const onProgress = new Channel<Progress>();
    onProgress.onmessage = (value) => {
      if (request.current === requestId) setProgress(value);
    };
    try {
      const result = await invoke<DownloadResult>("download_update", {
        version: offer.latest,
        requestId,
        onProgress,
      });
      if (request.current !== requestId) return;
      if (result.status === "ready") {
        setStage("ready");
      } else {
        request.current = null;
        setStage("available");
        if (result.status === "changed") onOfferChanged(result.update);
      }
    } catch (reason) {
      if (request.current !== requestId) return;
      request.current = null;
      setError(String(reason));
      setStage("available");
    }
  }

  async function install() {
    if (!request.current) return;
    setError("");
    setStage("installing");
    try {
      await beforeInstall();
      const restarting = await invoke<boolean>("install_update", { requestId: request.current });
      request.current = null;
      if (restarting === false) setStage("installed");
    } catch (reason) {
      setError(String(reason));
      setStage("ready");
    }
  }

  const percent = progress.total
    ? Math.min(100, Math.round(progress.downloaded / progress.total * 100))
    : null;
  return (
    <dialog
      ref={dialog}
      className="update-dialog"
      aria-labelledby="update-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        void cancel();
      }}
    >
      <div className="update-dialog-content">
        <header>
          <img src="/update-icon.png" alt="" />
          <div>
            <h2 id="update-dialog-title">{t(titles[stage])}</h2>
            <p>{t("Version {current} → {latest}", { current: offer.current, latest: offer.latest?.replace(/^v/, "") ?? "" })}</p>
          </div>
        </header>
        {stage === "available" && offer.notes && (
          <section className="update-notes">
            <strong>{t("What’s new")}</strong>
            <p>{offer.notes}</p>
          </section>
        )}
        {stage === "downloading" && (
          <div>
            <div className="update-progress-label">
              <span>{t("Downloading update")}</span>
              <span>{percent === null ? "" : `${formatNumber(percent)}%`}</span>
            </div>
            <progress
              aria-label={t("Update download progress")}
              max={100}
              value={percent ?? undefined}
            />
          </div>
        )}
        {error && <p role="alert" className="update-error">{error}</p>}
        <p>{t(descriptions[stage])}</p>
      </div>
      <footer>
        {stage !== "installing" && (
          <Button variant="outlined" disabled={canceling} onClick={() => void cancel()}>
            {stage === "downloading" ? t("Cancel") : stage === "installed" ? t("Close") : t("Later")}
          </Button>
        )}
        {stage === "available" && (
          <Button
            variant="primary"
            disabled={canceling}
            onClick={() => {
              if (offer.canInstall) void download();
              else void invoke("open_releases").catch((reason) => setError(String(reason)));
            }}
          >
            {offer.canInstall ? t("Download Update") : t("View release")}
          </Button>
        )}
        {stage === "ready" && (
          <Button variant="primary" disabled={canceling} onClick={() => void install()}>
            {t("Install and Restart")}
          </Button>
        )}
      </footer>
    </dialog>
  );
}
