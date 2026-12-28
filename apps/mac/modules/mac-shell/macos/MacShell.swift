import AppKit

/// Owns the app's windows and its session. A window's content is a React Native
/// screen; it learns through its properties which window it is and which file to show.
@MainActor
public final class MacShell: NSObject {
  public static let shared = MacShell()

  /// Set by the app: makes the React Native view for a window.
  public var makeContent: (([String: Any]) -> NSView)?
  /// Set by the module once JavaScript listens.
  var send: ((_ event: String, _ body: [String: Any]) -> Void)?

  private var windows: [Int: BookWindow] = [:]
  private var lastId = 0
  private var waiting: [URL] = []
  private var launched = false
  private lazy var menuBar = MenuBar(shell: self)
  private let session = Session()

  // MARK: Life of the app

  public func applicationWillFinishLaunching() {
    NSApp.mainMenu = menuBar.menu
  }

  /// Files opened from Finder win over the last session, as in Preview.
  public func applicationDidFinishLaunching() {
    launched = true
    if !waiting.isEmpty {
      waiting.forEach { open($0) }
    } else {
      let last = session.windows.filter { FileManager.default.fileExists(atPath: $0.path) }
      last.forEach { newWindow(showing: URL(fileURLWithPath: $0.path), frame: NSRectFromString($0.frame)) }
      if last.isEmpty { newWindow() }
    }
    waiting = []
  }

  public func applicationReopened() {
    if windows.isEmpty { newWindow() }
  }

  public func applicationWillTerminate() {
    saveSession()
    session.closed = true
  }

  // MARK: Windows

  /// The front window, also while another app is active, as when Finder opens a file.
  var frontWindow: BookWindow? {
    NSApp.keyWindow as? BookWindow ?? NSApp.mainWindow as? BookWindow ?? NSApp.orderedWindows.lazy.compactMap { $0 as? BookWindow }.first { $0.isVisible }
  }

  func window(_ id: Int) -> BookWindow? { windows[id] }

  @discardableResult
  func newWindow(showing file: URL? = nil, frame: NSRect? = nil) -> BookWindow {
    lastId += 1
    let id = lastId
    let window = BookWindow(id: id, file: file)
    var properties: [String: Any] = ["windowId": id]
    properties["path"] = file?.path
    window.show(makeContent?(properties) ?? NSView(), frame: frame, over: frontWindow)
    window.changed = { [weak self] in self?.saveSession() }
    window.closed = { [weak self] in
      self?.windows[id] = nil
      self?.saveSession()
    }
    windows[id] = window
    return window
  }

  /// Opens in the front window if that one is empty, else in a new one.
  public func open(_ file: URL) {
    guard launched else { return waiting.append(file) }
    if let open = windows.values.first(where: { $0.file?.standardizedFileURL == file.standardizedFileURL }) {
      open.makeKeyAndOrderFront(nil)
    } else if let window = frontWindow, window.file == nil {
      window.file = file
      send?("openFile", ["windowId": window.id, "path": file.path])
    } else {
      newWindow(showing: file)
    }
  }

  func chooseFiles() {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = true
    panel.allowedContentTypes = SupportedFiles.types
    panel.begin { response in
      guard response == .OK else { return }
      panel.urls.forEach { self.open($0) }
    }
  }

  /// JavaScript says what a window shows, once a file has been read.
  func setDocument(windowId: Int, path: String?, title: String) {
    guard let window = windows[windowId] else { return }
    window.setDocument(path.map { URL(fileURLWithPath: $0) }, title: title)
    if let file = window.file { NSDocumentController.shared.noteNewRecentDocumentURL(file) }
    saveSession()
  }

  func setCommands(windowId: Int, _ commands: [Command]) {
    windows[windowId]?.commands = commands
    if frontWindow?.id == windowId { menuBar.show(commands) }
  }

  func windowBecameKey(_ window: BookWindow) {
    menuBar.show(window.commands)
  }

  func run(_ command: String) {
    guard let window = frontWindow else { return }
    send?("command", ["windowId": window.id, "id": command])
  }

  private func saveSession() {
    guard !session.closed else { return }
    // From back to front, so that restoring them in this order stacks them the same way.
    session.windows = NSApp.orderedWindows.reversed().compactMap { window in
      guard let window = window as? BookWindow, windows[window.id] != nil, let file = window.file else { return nil }
      return .init(path: file.path, frame: NSStringFromRect(window.frame))
    }
  }
}

/// The open books and where their windows were, for the next start.
private final class Session {
  struct Window: Codable {
    var path: String
    var frame: String
  }

  /// While the app quits its windows close, which must not empty the session.
  var closed = false

  private let file = URL.applicationSupportDirectory
    .appending(path: Bundle.main.bundleIdentifier ?? "Freeloader", directoryHint: .isDirectory)
    .appending(path: "session.json")

  var windows: [Window] {
    get { (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode([Window].self, from: $0) } ?? [] }
    set {
      try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
      try? JSONEncoder().encode(newValue).write(to: file, options: .atomic)
    }
  }
}
