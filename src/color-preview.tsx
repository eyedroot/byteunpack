import "./color-preview.css";
import { useI18n } from "./i18n";

export function ColorPreview({ output }: { output: string }) {
  const { t } = useI18n();
  let hex: unknown;
  try {
    hex = JSON.parse(output)?.hex;
  } catch {
    return null;
  }
  if (typeof hex !== "string" || !/^#(?:[a-f\d]{6}|[a-f\d]{8})$/i.test(hex)) {
    return null;
  }

  return (
    <div className="color-preview">
      <div className="color-preview-swatch" role="img" aria-label={t("Color preview {hex}", { hex })}>
        <div className="color-preview-fill" style={{ backgroundColor: hex }} />
      </div>
      <span dir="ltr">{hex}</span>
    </div>
  );
}
