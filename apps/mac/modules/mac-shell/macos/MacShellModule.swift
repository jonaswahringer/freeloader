import AppKit
import ExpoModulesCore

public final class MacShellModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MacShell")
    Events("openFile", "command")

    OnCreate {
      DispatchQueue.main.async { [weak self] in
        MacShell.shared.send = { self?.sendEvent($0, $1) }
      }
    }

    AsyncFunction("open") { (path: String) in
      onMain { $0.open(URL(fileURLWithPath: path)) }
    }.runOnQueue(.main)
    AsyncFunction("chooseFiles") {
      onMain { $0.chooseFiles() }
    }.runOnQueue(.main)
    AsyncFunction("setDocument") { (windowId: Int, path: String?, title: String) in
      onMain { $0.setDocument(windowId: windowId, path: path, title: title) }
    }.runOnQueue(.main)
    AsyncFunction("setCommands") { (windowId: Int, commands: [Command]) in
      onMain { $0.setCommands(windowId: windowId, commands) }
    }.runOnQueue(.main)
  }
}

/// Tells the compiler what `runOnQueue(.main)` guarantees.
private func onMain(_ body: @MainActor (MacShell) -> Void) {
  MainActor.assumeIsolated { body(.shared) }
}
