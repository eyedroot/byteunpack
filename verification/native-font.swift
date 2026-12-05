import AppKit
import CoreText
import Foundation
import WebKit

let family = CommandLine.arguments.dropFirst().first ?? "Georgia"
let font = CTFontCreateWithName(family as CFString, 30, nil)
let actualFamily = CTFontCopyFamilyName(font) as String
guard actualFamily.caseInsensitiveCompare(family) == .orderedSame,
      let location = CTFontCopyAttribute(font, kCTFontURLAttribute) as? URL else {
    fputs("Font family is not installed or cannot be read: \(family)\n", stderr)
    exit(1)
}
let bytes = try Data(contentsOf: location)
let encoded = bytes.base64EncodedString()
let application = NSApplication.shared

final class Handler: NSObject, WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let result = message.body as? [String: Any],
              let loaded = result["loaded"] as? Bool,
              let selectedWidth = result["selected"] as? Double,
              let fallbackWidth = result["fallback"] as? Double,
              loaded, selectedWidth > 0, abs(selectedWidth - fallbackWidth) > 0.01 else {
            fputs("WebKit did not load a distinct font face: \(message.body)\n", stderr)
            exit(1)
        }
        print("PASS WebKit font face \(family): selected=\(selectedWidth), fallback=\(fallbackWidth)")
        exit(0)
    }
}
let handler = Handler()
let controller = WKUserContentController()
controller.add(handler, name: "result")
let configuration = WKWebViewConfiguration()
configuration.userContentController = controller
let webview = WKWebView(frame: NSRect(x: 0, y: 0, width: 300, height: 100), configuration: configuration)
let page = """
<html><style>@font-face{font-family:'ByteUnpack Test';src:url(data:font/ttf;base64,\(encoded))}</style>
<script>
(async () => {
  try {
    const faces = await document.fonts.load('30px "ByteUnpack Test"');
    const context = document.createElement('canvas').getContext('2d');
    context.font = '30px "ByteUnpack Test", monospace';
    const selected = context.measureText('WWWWiiii1234567890').width;
    context.font = '30px monospace';
    const fallback = context.measureText('WWWWiiii1234567890').width;
    window.webkit.messageHandlers.result.postMessage({loaded: faces.length > 0 && faces[0].status === 'loaded', selected, fallback});
  } catch (error) { window.webkit.messageHandlers.result.postMessage({error: String(error)}); }
})();
</script></html>
"""
webview.loadHTMLString(page, baseURL: nil)
DispatchQueue.main.asyncAfter(deadline: .now() + 15) {
    fputs("Timed out while loading a font in WebKit\n", stderr)
    exit(1)
}
application.run()
