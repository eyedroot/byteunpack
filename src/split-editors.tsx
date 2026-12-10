import {
  Children,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import "./split-editors.css";
import { useI18n } from "./i18n";

export function SplitEditors({
  children,
  layout,
}: {
  children: ReactNode;
  layout: "horizontal" | "vertical";
}) {
  const { t, direction } = useI18n();
  const [split, setSplit] = useState(50);
  const container = useRef<HTMLDivElement>(null);
  const panes = Children.toArray(children);
  function moveDivider(event: PointerEvent<HTMLDivElement>) {
    if (
      !container.current ||
      !event.currentTarget.hasPointerCapture(event.pointerId)
    )
      return;
    const bounds = container.current.getBoundingClientRect();
    const position =
      layout === "vertical"
        ? (event.clientY - bounds.top) / bounds.height
        : direction === "rtl"
          ? (bounds.right - event.clientX) / bounds.width
          : (event.clientX - bounds.left) / bounds.width;
    setSplit(Math.max(20, Math.min(80, position * 100)));
  }
  return (
    <div
      ref={container}
      className={`workspace-groups ${panes.length > 1 ? `is-split ${layout}` : ""}`}
      style={
        {
          "--group-first": `${split}fr`,
          "--group-second": `${100 - split}fr`,
        } as CSSProperties
      }
    >
      {panes[0]}
      {panes.length > 1 && (
        <div
          role="separator"
          tabIndex={0}
          aria-label={t("Resize editor groups")}
          aria-orientation={layout === "vertical" ? "horizontal" : "vertical"}
          aria-valuemin={20}
          aria-valuemax={80}
          aria-valuenow={Math.round(split)}
          className="split-handle group-divider"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            moveDivider(event);
          }}
          onPointerMove={moveDivider}
          onKeyDown={(event) => {
            const keys =
              layout === "vertical"
                ? ["ArrowUp", "ArrowDown"]
                : ["ArrowLeft", "ArrowRight"];
            const index = keys.indexOf(event.key);
            if (index < 0) return;
            event.preventDefault();
            setSplit((value) =>
              Math.max(20, Math.min(80, value + (index === 0 ? -5 : 5) * (layout === "horizontal" && direction === "rtl" ? -1 : 1))),
            );
          }}
        />
      )}
      {panes[1]}
    </div>
  );
}
