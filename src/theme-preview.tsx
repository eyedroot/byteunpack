import type { Preferences } from "./preferences";
import { useI18n } from "./i18n";

const light = [
  { id: "paper", label: "Paper" },
  { id: "glacier", label: "Glacier" },
  { id: "sand", label: "Sand" },
] as const;

const dark = [
  { id: "graphite", label: "Graphite" },
  { id: "midnight", label: "Midnight" },
  { id: "forest", label: "Forest" },
] as const;

function PaletteChoices<Id extends string>({
  title,
  palettes,
  selected,
  onSelect,
}: {
  title: string;
  palettes: readonly { id: Id; label: string }[];
  selected: Id;
  onSelect: (id: Id) => void;
}) {
  return (
    <fieldset className="theme-preview-group">
      <legend>{title}</legend>
      <div className="theme-preview-grid">
        {palettes.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="theme-preview-option"
            aria-pressed={selected === id}
            onClick={() => onSelect(id)}
          >
            <span
              className="theme-preview-editor"
              data-preview-palette={id}
              aria-hidden="true"
            >
              <span>{"{"}</span>
              <span>
                <span className="theme-preview-key">"theme"</span>:{" "}
                <span className="theme-preview-string">"{label}"</span>
              </span>
              <span>{"}"}</span>
            </span>
            <span className="theme-preview-label">{label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function ThemePreview({
  lightTheme,
  darkTheme,
  onChange,
}: {
  lightTheme: Preferences["lightTheme"];
  darkTheme: Preferences["darkTheme"];
  onChange: (patch: Partial<Preferences>) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="theme-preview-groups">
      <PaletteChoices
        title={t("Light themes")}
        palettes={light}
        selected={lightTheme}
        onSelect={(lightTheme) => onChange({ lightTheme })}
      />
      <PaletteChoices
        title={t("Dark themes")}
        palettes={dark}
        selected={darkTheme}
        onSelect={(darkTheme) => onChange({ darkTheme })}
      />
    </div>
  );
}
