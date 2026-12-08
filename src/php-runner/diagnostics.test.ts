import { describe, expect, it } from "vitest";
import { phpFailure } from "./diagnostics";

describe("PHP Runner diagnostics", () => {
  const stderr = 'PHP Parse error:  syntax error, unexpected token "}", expecting ";" in /internal/eval.php on line 6\n';
  const html = '<br />\n<b>Parse error</b>:  syntax error, unexpected token &quot;}&quot;, expecting &quot;;&quot; in <b>/internal/eval.php</b> on line <b>6</b><br />\n';

  it("extracts the stderr location and removes PHP's duplicate HTML", () => {
    const result = phpFailure(html, stderr, 255, false);
    expect(result.diagnostics).toEqual([{ line: 6, message: 'Parse error: syntax error, unexpected token "}", expecting ";"' }]);
    expect(result.message).toBe('PHP exited with status 255.\nParse error: syntax error, unexpected token "}", expecting ";" on line 6');
  });

  it("maps the injected opening tag back to the user's line", () => {
    const result = phpFailure(html, stderr, 255, true);
    expect(result.diagnostics[0].line).toBe(5);
    expect(result.message).toContain("on line 5");
  });

  it("recognizes PHP 7.4 parse errors and retains output before an error", () => {
    const legacy = "PHP Parse error:  syntax error, unexpected '}', expecting ';' or ',' in /internal/eval.php on line 6\n";
    const result = phpFailure(`Printed before error\n${html}`, legacy, 255, false);
    expect(result.message).toContain("Printed before error\nParse error: syntax error, unexpected '}'");
    expect(result.message).not.toContain("<b>");
    expect(result.diagnostics[0].line).toBe(6);
  });

  it("keeps unrelated output and avoids attaching unverified file locations", () => {
    const result = phpFailure("<b>user HTML</b>", "PHP Fatal error: test in /other.php on line 2\n", 255, false);
    expect(result.message).toContain("<b>user HTML</b>");
    expect(result.message).toContain("/other.php on line 2");
    expect(result.diagnostics).toEqual([]);
  });

  it("handles a fatal error's stack trace without marking a fabricated line", () => {
    const fatal = "PHP Fatal error:  Uncaught Error: Call to undefined function foo() in /internal/eval.php:3\nStack trace:\n#0 {main}\n  thrown in /internal/eval.php on line 3\n";
    const htmlFatal = "<br />\n<b>Fatal error</b>: Uncaught Error: Call to undefined function foo() in /internal/eval.php:3\nStack trace:\n#0 {main}\n  thrown in <b>/internal/eval.php</b> on line <b>3</b><br />\n";
    const result = phpFailure(`start${htmlFatal}`, fatal, 255, false);
    expect(result.diagnostics[0].line).toBe(3);
    expect(result.diagnostics[0].message).toContain("Call to undefined function foo()");
    expect(result.message.startsWith("PHP exited with status 255.\nstart\nFatal error:")).toBe(true);
    expect(result.message).not.toContain("<b>");
  });

  it("preserves user HTML before the runtime's own error", () => {
    const customHtml = '<br /><b>Parse error</b>: user output in <b>/internal/eval.php</b> on line <b>6</b><br />';
    const result = phpFailure(`${customHtml}\n${html}`, stderr, 255, false);
    expect(result.message).toContain(customHtml);
    expect(result.message).not.toContain("&quot;");
  });
});
