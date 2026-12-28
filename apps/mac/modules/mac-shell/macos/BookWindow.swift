import AppKit
import UniformTypeIdentifiers

final class BookWindow: NSWindow, NSWindowDelegate {
  let id: Int
  var file: URL?
  var commands: [Command] = []
  var changed: (() -> Void)?
  var closed: (() -> Void)?

  init(id: Int, file: URL?) {
    self.id = id
    self.file = file
    super.init(
      contentRect: NSRect(x: 0, y: 0, width: 980, height: 800),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    isReleasedWhenClosed = false
    // React Native adds and removes views all the time; Tab has to follow.
    autorecalculatesKeyViewLoop = true
    minSize = NSSize(width: 480, height: 320)
    title = file?.lastPathComponent ?? "Freeloader Test"
    delegate = self
  }

  func show(_ content: NSView, frame: NSRect?, over other: NSWindow?) {
    contentView = content
    if let frame, NSScreen.screens.contains(where: { $0.visibleFrame.intersects(frame) }) {
      setFrame(frame, display: false)
    } else {
      setContentSize(NSSize(width: 980, height: 800))
      if let other { setFrameTopLeftPoint(cascadeTopLeft(from: NSPoint(x: other.frame.minX + 24, y: other.frame.maxY - 24))) } else { center() }
    }
    makeKeyAndOrderFront(nil)
  }

  /// The title bar shows the file's icon, and a ⌘-click on it its folder.
  func setDocument(_ file: URL?, title: String) {
    self.file = file
    representedURL = file
    self.title = title
  }

  func windowDidBecomeKey(_ notification: Notification) { MacShell.shared.windowBecameKey(self) }
  func windowDidMove(_ notification: Notification) { changed?() }
  func windowDidEndLiveResize(_ notification: Notification) { changed?() }
  func windowWillClose(_ notification: Notification) {
    closed?()
    // Ends the React Native screen.
    contentView = nil
  }
}

enum SupportedFiles {
  static let types: [UTType] = [.pdf, .html, .json, .plainText] + ["md", "markdown"].compactMap { UTType(filenameExtension: $0) }
}
