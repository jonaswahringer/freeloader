import AppKit
import ExpoModulesCore

/// A menu item that JavaScript answers. It lists them again whenever one changes.
struct Command: Record {
  /// "-" is a separator.
  @Field var id = ""
  @Field var menu = ""
  @Field var title = ""
  @Field var key = ""
  @Field var modifiers: [String] = []
  @Field var enabled = true
  @Field var checked = false
}

/// The menu bar. The standard items go to whatever has the focus, as in every Mac
/// app, so a text view answers Copy or Find without any code of ours.
@MainActor
final class MenuBar: NSObject, NSMenuItemValidation {
  let menu = NSMenu()
  private unowned let shell: MacShell
  private var menus: [String: NSMenu] = [:]
  /// Items from JavaScript, to be taken out again.
  private var added: [NSMenuItem] = []

  init(shell: MacShell) {
    self.shell = shell
    super.init()
    build()
  }

  /// Puts the commands at the top of their menus, in the order JavaScript lists them.
  func show(_ commands: [Command]) {
    added.forEach { $0.menu?.removeItem($0) }
    added = []
    var next: [String: Int] = [:]
    for command in commands {
      guard let menu = menus[command.menu] else { continue }
      let item = command.id == "-" ? NSMenuItem.separator() : CommandItem(command, target: self, action: #selector(runCommand))
      menu.insertItem(item, at: next[command.menu, default: 0])
      next[command.menu, default: 0] += 1
      added.append(item)
    }
  }

  @objc private func runCommand(_ item: CommandItem) { shell.run(item.command.id) }
  @objc private func newWindow() { shell.newWindow() }
  @objc private func open() { shell.chooseFiles() }

  func validateMenuItem(_ item: NSMenuItem) -> Bool { (item as? CommandItem)?.command.enabled ?? true }

  private func build() {
    let name = ProcessInfo.processInfo.processName
    let app = add(name)
    app.addItem(withTitle: "About \(name)", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    app.addItem(.separator())
    NSApp.servicesMenu = submenu("Services", in: app)
    app.addItem(.separator())
    app.addItem(withTitle: "Hide \(name)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h").keyEquivalentModifierMask = [.command, .option]
    app.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Quit \(name)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

    let file = add("File")
    file.addItem(withTitle: "New Window", action: #selector(newWindow), keyEquivalent: "n").target = self
    file.addItem(withTitle: "Open…", action: #selector(open), keyEquivalent: "o").target = self
    // AppKit fills this menu, because of the item that clears it.
    submenu("Open Recent", in: file).addItem(withTitle: "Clear Menu", action: #selector(NSDocumentController.clearRecentDocuments(_:)), keyEquivalent: "")
    file.addItem(.separator())
    file.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")

    let edit = add("Edit")
    edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
    edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
    edit.addItem(.separator())
    edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    edit.addItem(.separator())
    let find = submenu("Find", in: edit)
    for (title, key, action) in [
      ("Find…", "f", NSTextFinder.Action.showFindInterface), ("Find Next", "g", .nextMatch),
      ("Find Previous", "G", .previousMatch), ("Use Selection for Find", "e", .setSearchString),
    ] {
      find.addItem(withTitle: title, action: #selector(NSResponder.performTextFinderAction(_:)), keyEquivalent: key).tag = action.rawValue
    }
    let speech = submenu("Speech", in: edit)
    speech.addItem(withTitle: "Start Speaking", action: #selector(NSTextView.startSpeaking(_:)), keyEquivalent: "")
    speech.addItem(withTitle: "Stop Speaking", action: #selector(NSTextView.stopSpeaking(_:)), keyEquivalent: "")

    let view = add("View")
    view.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f").keyEquivalentModifierMask = [.command, .control]

    _ = add("Go")

    let window = add("Window")
    window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    window.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
    window.addItem(.separator())
    window.addItem(withTitle: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
    NSApp.windowsMenu = window
    NSApp.helpMenu = add("Help")
  }

  private func add(_ title: String) -> NSMenu {
    let added = submenu(title, in: menu)
    menus[title] = added
    return added
  }

  private func submenu(_ title: String, in parent: NSMenu) -> NSMenu {
    let item = parent.addItem(withTitle: title, action: nil, keyEquivalent: "")
    let submenu = NSMenu(title: title)
    item.submenu = submenu
    return submenu
  }
}

private final class CommandItem: NSMenuItem {
  let command: Command

  init(_ command: Command, target: AnyObject, action: Selector) {
    self.command = command
    super.init(title: command.title, action: action, keyEquivalent: command.key)
    self.target = target
    state = command.checked ? .on : .off
    let known: [String: NSEvent.ModifierFlags] = ["command": .command, "option": .option, "shift": .shift, "control": .control]
    keyEquivalentModifierMask = NSEvent.ModifierFlags(command.modifiers.compactMap { known[$0] })
  }

  required init(coder: NSCoder) { fatalError("Menus are made in code") }
}
