import { useI18n } from "./i18n";
type Value = string | boolean;
export type Parameters = Record<string, Value>;

type Field =
  | {
      key: string;
      label: string;
      placeholder?: string;
      type?: "text" | "password" | "multiline" | "check";
      initial?: boolean;
    }
  | { key: string; label: string; choices: [string, string][] };

function fieldsFor(tool: string, mode: string): Field[] {
  switch (tool) {
    case "json":
      return mode === "path"
        ? [{ key: "path", label: "JSONPath", placeholder: "$.items[*].name" }]
        : [];
    case "jwt":
      if (mode === "inspect") return [];
      return mode.startsWith("hs")
        ? [{ key: "key", label: "HMAC secret", type: "password" }]
        : [{ key: "key", label: "Public key (PEM)", type: "multiline" }];
    case "ids":
      return mode === "uuid-v3" || mode === "uuid-v5"
        ? [
            {
              key: "namespace",
              label: "Namespace UUID",
              placeholder: "URL namespace by default",
            },
          ]
        : [];
    case "regex":
      return [
        { key: "pattern", label: "Pattern", placeholder: "(?<word>\\w+)" },
        { key: "flags", label: "Flags", placeholder: "igms" },
        ...(mode === "replace"
          ? [{ key: "replacement", label: "Replacement", placeholder: "$word" }]
          : []),
      ];
    case "number-base":
      return [
        {
          key: "base",
          label: "Input base",
          choices: [
            ["", "Auto"],
            ["2", "Binary"],
            ["8", "Octal"],
            ["10", "Decimal"],
            ["16", "Hexadecimal"],
          ],
        },
      ];
    case "csv-json":
    case "json-csv":
      return [
        {
          key: "delimiter",
          label: "Delimiter",
          choices: [
            [",", "Comma"],
            [";", "Semicolon"],
            ["\t", "Tab"],
            ["|", "Pipe"],
          ],
        },
        { key: "header", label: "Header row", type: "check", initial: true },
        tool === "json-csv"
          ? { key: "flatten", label: "Flatten nested objects", type: "check" }
          : { key: "transpose", label: "Transpose rows", type: "check" },
      ];
    case "cron":
      return [
        {
          key: "timezone",
          label: "Time zone",
          placeholder: "UTC or Asia/Seoul",
        },
      ];
    case "string-inspect":
      return [
        { key: "filter", label: "Word filter" },
        { key: "case_sensitive", label: "Case sensitive", type: "check" },
      ];
    case "qr":
      return mode === "generate"
        ? [
            {
              key: "correction",
              label: "Error correction",
              choices: [
                ["M", "Medium (M)"],
                ["L", "Low (L)"],
                ["Q", "Quartile (Q)"],
                ["H", "High (H)"],
              ],
            },
          ]
        : [];
    default:
      return [];
  }
}

function fieldValue(field: Field, values: Parameters): Value {
  if (values[field.key] !== undefined) return values[field.key];
  if ("choices" in field) return field.choices[0][0];
  return field.type === "check" ? (field.initial ?? false) : "";
}

export function secondaryInput(
  tool: string,
  mode: string,
  values: Parameters,
  comparison: string,
): string | undefined {
  if (tool === "diff") return comparison;
  const fields = fieldsFor(tool, mode);
  if (["regex", "json-csv", "csv-json", "string-inspect"].includes(tool)) {
    return JSON.stringify(
      Object.fromEntries(
        fields.map((field) => [field.key, fieldValue(field, values)]),
      ),
    );
  }
  if (fields.length === 0) return undefined;
  return String(fieldValue(fields[0], values)) || undefined;
}

export function ToolOptions({
  tool,
  mode,
  values,
  update,
}: {
  tool: string;
  mode: string;
  values: Parameters;
  update: (key: string, value: Value) => void;
}) {
  const { t } = useI18n();
  const fields = fieldsFor(tool, mode);
  if (!fields.length) return null;

  return (
    <div className="tool-options">
      {fields.map((field) => {
        const value = fieldValue(field, values);
        const label = <span>{t(field.label)}</span>;
        if ("choices" in field) {
          return (
            <label key={field.key}>
              {label}
              <select
                value={String(value)}
                onChange={(event) => update(field.key, event.target.value)}
              >
                {field.choices.map(([key, text]) => (
                  <option key={key} value={key}>
                    {t(text)}
                  </option>
                ))}
              </select>
            </label>
          );
        }
        if (field.type === "check") {
          return (
            <label key={field.key} className="tool-checkbox">
              <input
                type="checkbox"
                checked={value === true}
                onChange={(event) => update(field.key, event.target.checked)}
              />
              {label}
            </label>
          );
        }
        if (field.type === "multiline") {
          return (
            <label key={field.key}>
              {label}
              <textarea
                rows={2}
                value={String(value)}
                onChange={(event) => update(field.key, event.target.value)}
                spellCheck={false}
              />
            </label>
          );
        }
        return (
          <label key={field.key}>
            {label}
            <input
              type={field.type ?? "text"}
              value={String(value)}
              placeholder={field.placeholder ? t(field.placeholder) : undefined}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => update(field.key, event.target.value)}
            />
          </label>
        );
      })}
    </div>
  );
}
