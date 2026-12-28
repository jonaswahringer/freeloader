internal import Expo
internal import MacShell
internal import React
internal import ReactAppDependencyProvider

/// Starts React Native and hands macOS's messages to the shell, which owns the windows.
@main
final class AppDelegate: ExpoAppDelegate {
  private let reactNativeDelegate = ReactNativeDelegate()
  private var factory: ExpoReactNativeFactory?

  static func main() {
    let delegate = AppDelegate()
    NSApplication.shared.delegate = delegate
    withExtendedLifetime(delegate) { NSApplication.shared.run() }
  }

  override func applicationWillFinishLaunching(_ notification: Notification) {
    super.applicationWillFinishLaunching(notification)
    reactNativeDelegate.dependencyProvider = RCTAppDependencyProvider()
    let factory = ExpoReactNativeFactory(delegate: reactNativeDelegate)
    self.factory = factory
    MacShell.shared.makeContent = { properties in
      factory.rootViewFactory.view(withModuleName: "main", initialProperties: properties)
    }
    MacShell.shared.applicationWillFinishLaunching()
  }

  override func applicationDidFinishLaunching(_ notification: Notification) {
    super.applicationDidFinishLaunching(notification)
    MacShell.shared.applicationDidFinishLaunching()
  }

  override func application(_ application: NSApplication, open urls: [URL]) {
    urls.filter(\.isFileURL).forEach { MacShell.shared.open($0) }
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    MacShell.shared.applicationReopened()
    return true
  }

  override func applicationWillTerminate(_ notification: Notification) {
    super.applicationWillTerminate(notification)
    MacShell.shared.applicationWillTerminate()
  }
}

private final class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
  override func bundleURL() -> URL? {
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
  }
}
