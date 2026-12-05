import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SplitEditors } from "./split-editors";

describe("editor groups", () => {
  it("renders both workbenches with a keyboard-accessible divider", () => {
    const html = renderToStaticMarkup(
      <SplitEditors layout="horizontal">
        <section>First group</section>
        <section>Second group</section>
      </SplitEditors>,
    );
    expect(html).toContain("First group");
    expect(html).toContain("Second group");
    expect(html).toContain('aria-label="Resize editor groups"');
    expect(html).toContain('aria-orientation="vertical"');
  });

  it("renders a single workbench without a divider", () => {
    const html = renderToStaticMarkup(
      <SplitEditors layout="vertical">
        <section>Only group</section>
      </SplitEditors>,
    );
    expect(html).toContain("Only group");
    expect(html).not.toContain('role="separator"');
  });
});
