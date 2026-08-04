import Foundation

/// The complete interface between the Chrome extension and the app.
///
/// Keeping the route parser here means the extension only needs to know one
/// stable shape, while validation and future route changes remain local to the
/// app. In particular, a custom URL can never make the importer fetch a local
/// file or an arbitrary scheme.
enum FreeloaderExtensionRoute {
    static let scheme = "freeloader"

    static func sourceURL(from route: URL) -> URL? {
        guard route.scheme?.lowercased() == scheme,
              route.host?.lowercased() == "open",
              let components = URLComponents(url: route, resolvingAgainstBaseURL: false),
              let value = components.queryItems?.first(where: { $0.name == "url" })?.value,
              let source = URL(string: value),
              let sourceScheme = source.scheme?.lowercased(),
              (sourceScheme == "https" || sourceScheme == "http"),
              source.host != nil else { return nil }
        return source
    }
}
