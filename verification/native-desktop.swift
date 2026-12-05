import AppKit

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(1)
}

guard CommandLine.arguments.count == 3, let pid = Int32(CommandLine.arguments[1]) else {
  fail("Usage: native-desktop.swift PID fixture-directory")
}
let folder = URL(fileURLWithPath: CommandLine.arguments[2])
let root = AXUIElementCreateApplication(pid)
func ax<T>(_ element: AXUIElement, _ key: String) -> T? {
  var result: CFTypeRef?
  return AXUIElementCopyAttributeValue(element, key as CFString, &result) == .success
    ? result as? T : nil
}
func nodes(_ parent: AXUIElement) -> [AXUIElement] {
  let children: [AXUIElement] = ax(parent, kAXChildrenAttribute) ?? []
  return children + children.flatMap(nodes)
}
func label(_ element: AXUIElement) -> String {
  let title: String = ax(element, kAXTitleAttribute) ?? ""
  return title.isEmpty ? ax(element, kAXDescriptionAttribute) ?? "" : title
}
func namedWindow(_ name: String) -> AXUIElement? {
  let windows: [AXUIElement] = ax(root, kAXWindowsAttribute) ?? []
  return windows.first { label($0) == name }
}
func role(_ node: AXUIElement) -> String { ax(node, kAXRoleAttribute) ?? "" }
func control(_ parent: AXUIElement, role requestedRole: String, matching matches: (String) -> Bool)
  -> AXUIElement?
{
  nodes(parent).first { role($0) == requestedRole && matches(label($0)) }
}
func wait<T>(_ needs: String, _ body: () -> T?) -> T {
  for _ in 0..<45 {
    if let result = body() { return result }
    Thread.sleep(forTimeInterval: 0.15)
  }
  fail(needs)
}
func press(_ control: AXUIElement) {
  guard AXUIElementPerformAction(control, kAXPressAction as CFString) == .success else {
    fail("Could not activate \(label(control))")
  }
}
func key(_ keyCode: CGKeyCode, _ flags: CGEventFlags = []) {
  for down in [true, false] {
    let event = CGEvent(keyboardEventSource: nil, virtualKey: keyCode, keyDown: down)
    event?.flags = flags
    event?.post(tap: .cghidEventTap)
  }
}
func goToPath(_ path: String) {
  key(5, [.maskCommand, .maskShift])
  let pathField: AXUIElement = wait("The file dialog path field did not open") {
    guard let focused: AXUIElement = ax(root, kAXFocusedUIElementAttribute),
      (ax(focused, kAXIdentifierAttribute) as String?) == "PathTextField"
    else { return nil }
    return focused
  }
  guard
    AXUIElementSetAttributeValue(pathField, kAXValueAttribute as CFString, path as CFString)
      == .success
  else {
    fail("The file dialog path field could not be set")
  }
  Thread.sleep(forTimeInterval: 0.6)
  key(36)
  Thread.sleep(forTimeInterval: 0.6)
}

let main: AXUIElement = wait("Workspace window did not appear") { namedWindow("ByteUnpack") }
AXUIElementSetAttributeValue(root, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
AXUIElementPerformAction(main, kAXRaiseAction as CFString)
let open: AXUIElement = wait("Open file button unavailable") {
  control(main, role: kAXButtonRole, matching: { $0 == "Open file" })
}
press(open)
let firstPicker: AXUIElement = wait("macOS Open dialog unavailable") { namedWindow("Open") }
let cancel: AXUIElement = wait("Cancel button unavailable") {
  control(firstPicker, role: kAXButtonRole, matching: { $0 == "Cancel" })
}
press(cancel)
let _: Bool = wait("Cancel did not dismiss the Open dialog") {
  namedWindow("Open") == nil ? true : nil
}
press(open)
let picker: AXUIElement = wait("macOS Open dialog did not reopen") { namedWindow("Open") }
AXUIElementPerformAction(picker, kAXRaiseAction as CFString)
goToPath(folder.appendingPathComponent("input.json").path)
let fileRow: AXUIElement = wait("Test input file not visible") {
  nodes(picker).first {
    role($0) == kAXRowRole
      && nodes($0).contains { (ax($0, kAXValueAttribute) as String?) == "input.json" }
  }
}
AXUIElementSetAttributeValue(fileRow, kAXSelectedAttribute as CFString, kCFBooleanTrue)
let openConfirm: AXUIElement = wait("macOS Open confirmation unavailable") {
  control(picker, role: kAXButtonRole, matching: { $0 == "Open" })
}
press(openConfirm)
let _: AXUIElement = wait("The chosen file did not appear in the input editor") {
  nodes(main).first {
    label($0) == "Input" && (ax($0, kAXValueAttribute) as String?)?.contains("테스트") == true
  }
}
let run: AXUIElement = wait("Run button unavailable") {
  control(main, role: kAXButtonRole, matching: { $0.hasPrefix("Run") })
}
press(run)
let _: AXUIElement = wait("The JSON formatter did not produce output") {
  nodes(main).first {
    label($0) == "Output" && (ax($0, kAXValueAttribute) as String?)?.contains("테스트") == true
  }
}
let save: AXUIElement = wait("Save button unavailable") {
  control(main, role: kAXButtonRole, matching: { $0 == "Save" })
}
press(save)
let savePanel: AXUIElement = wait("macOS Save sheet unavailable") {
  nodes(main).first { role($0) == kAXSheetRole }
}
goToPath(folder.path)
let filename: AXUIElement = wait("The Save As field is unavailable") {
  nodes(savePanel).first {
    role($0) == kAXTextFieldRole
      && ((ax($0, kAXValueAttribute) as String?)?.hasPrefix("byteunpack-json") == true
        || label($0) == "Save As:")
  }
}
AXUIElementSetAttributeValue(filename, kAXValueAttribute as CFString, "output.txt" as CFString)
let saveConfirm: AXUIElement = wait("macOS Save confirmation unavailable") {
  control(savePanel, role: kAXButtonRole, matching: { $0 == "Save" })
}
press(saveConfirm)
let _: Bool = wait("Output was not written to the requested directory") {
  FileManager.default.fileExists(atPath: folder.appendingPathComponent("output.txt").path)
    ? true : nil
}
print("PASS actual open, format and save")

let settingsButton: AXUIElement = wait("Settings button unavailable") {
  control(main, role: kAXButtonRole, matching: { $0 == "Settings" })
}
press(settingsButton)
func settingsWindow() -> AXUIElement {
  let settings: AXUIElement = wait("Settings window unavailable") {
    namedWindow("ByteUnpack Settings")
  }
  let general: AXUIElement = wait("The General settings tab is unavailable") {
    control(settings, role: kAXButtonRole, matching: { $0.contains("General") })
  }
  press(general)
  return settings
}

func autoRunToggle(_ settings: AXUIElement) -> AXUIElement {
  wait("The automatic-run setting is unavailable") {
    control(
      settings, role: kAXCheckBoxRole,
      matching: {
        $0.contains("Run automatically") || $0.contains("Auto run")
      })
  }
}

let settings = settingsWindow()
let toggle = autoRunToggle(settings)
let previous: Int = ax(toggle, kAXValueAttribute) ?? -1
press(toggle)
let changed: Int = wait("Auto run did not propagate from Settings to the main window") {
  guard
    let mainToggle = control(
      main, role: kAXCheckBoxRole,
      matching: {
        $0.localizedCaseInsensitiveContains("run")
          || $0.localizedCaseInsensitiveContains("process input")
      }),
    let current: Int = ax(toggle, kAXValueAttribute), current != previous,
    (ax(mainToggle, kAXValueAttribute) as Int?) == current
  else { return nil }
  return current
}

let closeButton: AXUIElement = wait("Settings close button unavailable") {
  nodes(settings).first { (ax($0, kAXSubroleAttribute) as String?) == kAXCloseButtonSubrole }
}
press(closeButton)
let _: Bool = wait("Settings did not close") {
  namedWindow("ByteUnpack Settings") == nil ? true : nil
}
press(settingsButton)
let reopened = settingsWindow()
let restored = autoRunToggle(reopened)
guard (ax(restored, kAXValueAttribute) as Int?) == changed else {
  fail("Auto run did not persist after reopening Settings")
}
press(restored)
print("PASS actual settings synchronization and persistence")

let checkNow: AXUIElement = wait("Update check button unavailable") {
  control(reopened, role: kAXButtonRole, matching: { $0 == "Check now" })
}
press(checkNow)
let result: String = wait("The GitHub release check did not complete") {
  nodes(reopened).compactMap { ax($0, kAXValueAttribute) as String? }.first {
    $0.contains("Current version") || $0.contains("available") || $0.contains("up to date")
  }
}
print("PASS actual update check. " + result)
