import AppKit

let identifier = CommandLine.arguments.dropFirst().first ?? "app.byteunpack.desktop"
guard AXIsProcessTrusted(),
  let app = NSRunningApplication.runningApplications(withBundleIdentifier: identifier)
    .max(by: { ($0.launchDate ?? .distantPast) < ($1.launchDate ?? .distantPast) })
else { fatalError("Open ByteUnpack and enable Accessibility access.") }

let root = AXUIElementCreateApplication(app.processIdentifier)
func value<T>(_ node: AXUIElement, _ key: String) -> T? {
  var result: CFTypeRef?
  guard AXUIElementCopyAttributeValue(node, key as CFString, &result) == .success else {
    return nil
  }
  return result as? T
}
func origin(_ node: AXUIElement) -> CGPoint {
  var result = CGPoint.zero
  guard let raw: AXValue = value(node, kAXPositionAttribute),
    AXValueGetValue(raw, .cgPoint, &result)
  else { fatalError("Window position unavailable.") }
  return result
}
func post(_ type: CGEventType, _ point: CGPoint) {
  guard
    let event = CGEvent(
      mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)
  else { return }
  event.setIntegerValueField(.mouseEventClickState, value: 1)
  event.post(tap: .cghidEventTap)
}
func drag(_ start: CGPoint, _ destination: CGPoint) {
  post(.mouseMoved, start)
  post(.leftMouseDown, start)
  Thread.sleep(forTimeInterval: 0.15)
  for step in 1...30 {
    let fraction = CGFloat(step) / 30
    post(
      .leftMouseDragged,
      CGPoint(
        x: start.x + (destination.x - start.x) * fraction,
        y: start.y + (destination.y - start.y) * fraction))
    Thread.sleep(forTimeInterval: 0.01)
  }
  post(.leftMouseUp, destination)
  Thread.sleep(forTimeInterval: 0.3)
}
guard let windows: [AXUIElement] = value(root, kAXWindowsAttribute),
  let window = windows.first(where: { (value($0, kAXTitleAttribute) as String?) == "ByteUnpack" })
else { fatalError("Workspace window unavailable.") }
let activation = AXUIElementSetAttributeValue(
  root, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
let raise = AXUIElementPerformAction(window, kAXRaiseAction as CFString)
Thread.sleep(forTimeInterval: 0.5)
print(
  "activation", activation.rawValue, "raise", raise.rawValue, "frontmost",
  value(root, kAXFrontmostAttribute) as Bool? ?? false)
let initial = origin(window)
print("position", initial)
fflush(stdout)
let offset = CommandLine.arguments.dropFirst(2).first.flatMap(Double.init) ?? 280
let source = CGPoint(x: initial.x + offset, y: initial.y + 24)
let windowsInfo =
  CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
  as? [[String: Any]] ?? []
let ownerAtStart = windowsInfo.first {
  guard let data = $0[kCGWindowBounds as String] as? [String: Any],
    let rect = CGRect(dictionaryRepresentation: data as CFDictionary)
  else { return false }
  return rect.contains(source) && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0
}
print(
  "target PID", app.processIdentifier, "owner at start",
  ownerAtStart?[kCGWindowOwnerPID as String] as? Int ?? -1)
drag(source, CGPoint(x: source.x + 70, y: source.y + 45))
let moved = origin(window)
guard hypot(moved.x - initial.x, moved.y - initial.y) > 30 else {
  fatalError("Dragging the title bar did not move the window.")
}
print(
  "PASS: title bar drag moved the window by \(moved.x - initial.x), \(moved.y - initial.y) points")
let restoreSource = CGPoint(x: source.x + moved.x - initial.x, y: source.y + moved.y - initial.y)
drag(restoreSource, source)
