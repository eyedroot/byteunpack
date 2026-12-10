import { useEffect, useRef, useState } from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { ToolIcon } from "./tool-icon";
import type { Tool } from "./tools";
import { useI18n } from "./i18n";
import "./command-palette.css";

type Command = { name: string; shortcut: string; action: () => void };

export function nextPaletteIndex(index: number, count: number, key: string): number {
  if (!count) return -1;
  if (key === "ArrowDown") return (index + 1) % count;
  if (key === "ArrowUp") return (index - 1 + count) % count;
  return Math.min(index, count - 1);
}

export function CommandPalette({ tools, commands, query, onQuery, onChoose, onClose }: {
  tools: Tool[];
  commands: Command[];
  query: string;
  onQuery: (value: string) => void;
  onChoose: (tool: Tool) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [activeIndex, setActiveIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const items = useRef(new Map<number, HTMLButtonElement>());
  const count = tools.length + commands.length;
  const selected = Math.max(0, Math.min(activeIndex, count - 1));

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => { setActiveIndex(0); }, [query]);
  useEffect(() => {
    items.current.get(selected)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function activate(index: number) {
    if (index < tools.length) onChoose(tools[index]);
    else {
      const command = commands[index - tools.length];
      if (command) { onClose(); command.action(); }
    }
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true"
        aria-label={t("Search tools and commands")} onMouseDown={(event) => event.stopPropagation()}>
        <div className="palette-search">
          <Search size={19} />
          <input ref={input} value={query} role="combobox" aria-label={t("Search tools and commands")}
            aria-expanded="true" aria-controls="command-palette-results"
            aria-activedescendant={count ? `command-palette-option-${selected}` : undefined}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((current) => nextPaletteIndex(current, count, event.key));
              } else if (event.key === "Enter" && count) {
                event.preventDefault();
                activate(selected);
              } else if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              }
            }}
            placeholder={t("Search tools and commands...")} />
          <kbd>ESC</kbd>
        </div>
        <div className="palette-list" id="command-palette-results" role="listbox" aria-label={t("Search results")}>
          {tools.length > 0 && <div className="palette-label" role="presentation">{t("Tools")}</div>}
          {tools.map((tool, index) => (
            <button type="button" role="option" id={`command-palette-option-${index}`}
              aria-selected={selected === index} key={tool.id}
              ref={(element) => { if (element) items.current.set(index, element); else items.current.delete(index); }}
              onMouseMove={() => setActiveIndex(index)} onClick={() => activate(index)}>
              <ToolIcon toolId={tool.id} />
              <span className="palette-item-text"><strong>{t(tool.name)}</strong><small>{t(tool.description)}</small></span>
              <CornerDownLeft size={15} />
            </button>
          ))}
          {commands.length > 0 && <div className="palette-label" role="presentation">{t("Commands")}</div>}
          {commands.map((command, index) => {
            const option = tools.length + index;
            return <button type="button" role="option" id={`command-palette-option-${option}`}
              aria-selected={selected === option} key={command.name}
              ref={(element) => { if (element) items.current.set(option, element); else items.current.delete(option); }}
              onMouseMove={() => setActiveIndex(option)} onClick={() => activate(option)}>
              <CornerDownLeft size={16} /><strong>{command.name}</strong>
              {command.shortcut && <kbd>{command.shortcut}</kbd>}
            </button>;
          })}
          {!count && <div className="no-results">{t("No results")}</div>}
        </div>
      </div>
    </div>
  );
}
