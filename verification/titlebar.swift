import AppKit

func attribute<T>(_ element: AXUIElement, _ name: String) -> T? {
  var value: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else {
    return nil
  }
  return value as? T
}

func bounds(_ element: AXUIElement) -> CGRect? {
  guard let origin: AXValue = attribute(element, kAXPositionAttribute),
    let extent: AXValue = attribute(element, kAXSizeAttribute)
  else { return nil }
  var point = CGPoint.zero
  var size = CGSize.zero
  guard AXValueGetValue(origin, .cgPoint, &point), AXValueGetValue(extent, .cgSize, &size) else {
    return nil
  }
  return CGRect(origin: point, size: size)
}

func descendants(_ element: AXUIElement) -> [AXUIElement] {
  let children: [AXUIElement] = attribute(element, kAXChildrenAttribute) ?? []
  return children + children.flatMap(descendants)
}

func fail(_ reason: String) -> Never {
  FileHandle.standardError.write(Data((reason + "\n").utf8))
  exit(1)
}

let identifier = CommandLine.arguments.dropFirst().first ?? "app.byteunpack.desktop"
guard AXIsProcessTrusted() else { fail("Enable Accessibility for the test runner.") }
guard
  let app = NSRunningApplication.runningApplications(withBundleIdentifier: identifier)
    .max(by: { ($0.launchDate ?? .distantPast) < ($1.launchDate ?? .distantPast) })
else { fail("Open the new ByteUnpack app first.") }

let root = AXUIElementCreateApplication(app.processIdentifier)
let windows: [AXUIElement] = attribute(root, kAXWindowsAttribute) ?? []
guard
  let window = windows.first(where: {
    (attribute($0, kAXTitleAttribute) as String?) == "ByteUnpack"
  }),
  let windowBounds = bounds(window)
else { fail("The ByteUnpack workspace window is unavailable.") }

let elements = descendants(window)
guard
  let toggle = elements.first(where: {
    (attribute($0, kAXTitleAttribute) as String?) == "Toggle tool sidebar"
      || (attribute($0, kAXDescriptionAttribute) as String?) == "Toggle tool sidebar"
  }), let toolbarControl = bounds(toggle)
else { fail("The sidebar control is unavailable.") }

let toolbarOffset = toolbarControl.midY - windowBounds.minY
for subrole in [kAXCloseButtonSubrole, kAXMinimizeButtonSubrole, kAXZoomButtonSubrole] {
  guard
    let button = elements.first(where: {
      let actual = attribute($0, kAXSubroleAttribute) as String?
      let acceptsFullScreen = subrole == kAXZoomButtonSubrole
      return actual == subrole || (acceptsFullScreen && actual == kAXFullScreenButtonSubrole)
    }),
    let buttonBounds = bounds(button)
  else { fail("Could not find native window control \(subrole).") }
  let offset = buttonBounds.midY - windowBounds.minY
  let difference = abs(offset - toolbarOffset)
  print("\(subrole): \(offset) pt, web control: \(toolbarOffset) pt, difference: \(difference) pt")
  guard difference <= 2 else {
    fail("Window control center differs from the web toolbar by more than 2 pt.")
  }
}
