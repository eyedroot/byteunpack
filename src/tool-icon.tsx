import { ArrowLeftRight } from "lucide-react";
import { formatConversionToolIds, tools } from "./tools";
import "./tool-icon.css";

const toolIcons: Partial<Record<string, string>> = {
  json: new URL("./assets/tool-icons/json.svg", import.meta.url).href,
  "html-format": new URL("./assets/tool-icons/html.svg", import.meta.url).href,
  "css-format": new URL("./assets/tool-icons/css.svg", import.meta.url).href,
  "js-format": new URL("./assets/tool-icons/javascript.svg", import.meta.url).href,
  "erb-format": new URL("./assets/tool-icons/ruby.svg", import.meta.url).href,
  "less-format": new URL("./assets/tool-icons/less.svg", import.meta.url).href,
  "scss-format": new URL("./assets/tool-icons/sass.svg", import.meta.url).href,
  "xml-format": new URL("./assets/tool-icons/xml.svg", import.meta.url).href,
  "sql-format": new URL("./assets/tool-icons/database.svg", import.meta.url).href,
  "php-runner": new URL("./assets/tool-icons/php.svg", import.meta.url).href,
  "rust-runner": new URL("./assets/tool-icons/rust.svg", import.meta.url).href,
};

export function ToolIcon({ toolId }: { toolId: string }) {
  const tool = tools.find((entry) => entry.id === toolId);
  if (!tool) return null;
  const src = toolIcons[toolId];
  const isConversion = formatConversionToolIds.has(toolId);
  const Icon = isConversion ? ArrowLeftRight : tool.icon;
  const groupClass = tool.group.replace(/[^a-z]/gi, "").toLowerCase();
  return (
    <span
      className={`tool-identity tool-identity--${groupClass}`}
      data-tool-icon={toolId}
      aria-hidden="true"
    >
      {src ? (
        <img className="tool-format" src={src} alt="" draggable={false} />
      ) : (
        <Icon
          className={isConversion ? "tool-conversion-icon" : undefined}
          size={16}
          strokeWidth={1.7}
        />
      )}
    </span>
  );
}
