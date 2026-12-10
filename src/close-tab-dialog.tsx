import { useEffect, useRef } from "react";
import { Button } from "./design-system/components";
import { useI18n } from "./i18n";
import "./close-tab-dialog.css";

export function CloseTabDialog({
  name,
  onCancel,
  onConfirm,
}: {
  name: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    element?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="close-tab-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="close-tab-title"
      aria-describedby="close-tab-description"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div className="close-tab-dialog-content">
        <h2 id="close-tab-title">{t("Close tab?")}</h2>
        <p id="close-tab-description">
          {t("Closing “{name}” removes its contents from this workspace.", { name })}
        </p>
      </div>
      <footer>
        <Button variant="outlined" onClick={onCancel}>{t("Cancel")}</Button>
        <Button variant="primary" onClick={onConfirm}>{t("Close Tab")}</Button>
      </footer>
    </dialog>
  );
}
