import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ColorPreview } from "./color-preview";

describe("Color preview", () => {
  it("renders the color from the last successful result", () => {
    const rendered = renderToStaticMarkup(
      <ColorPreview output={'{"hex":"#7A8B6C"}'} />,
    );
    expect(rendered).toContain('aria-label="Color preview #7A8B6C"');
    expect(rendered).toContain("background-color:#7A8B6C");
  });

  it("preserves alpha and rejects malformed output", () => {
    expect(renderToStaticMarkup(
      <ColorPreview output={'{"hex":"#7A8B6C80"}'} />,
    )).toContain("background-color:#7A8B6C80");
    expect(renderToStaticMarkup(
      <ColorPreview output={'{"hex":"red; background:url(https://example.com)"}'} />,
    )).toBe("");
    expect(renderToStaticMarkup(<ColorPreview output="invalid" />)).toBe("");
  });
});
