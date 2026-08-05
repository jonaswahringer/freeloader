import Foundation

// MARK: - Leaving the book (ticket 49)
//
// Following an external link is the one thing the reader can do from inside a
// book that the app cannot undo. Back walks the cursor home; it cannot close a
// browser tab, and it cannot un-send the request a tracking URL just made. So
// a destination the reader has not already trusted asks first, showing the
// host it is actually about to open — which is also the only defence against a
// label that says one thing and points at another.
//
// Internal links never ask. They do not leave the document, and `dropCheckpoint`
// already makes them reversible.

enum LinkTrust {
    /// Hosts that never raise the warning.
    ///
    /// Deliberately short and deliberately boring: reference material a reading
    /// app's books cite constantly, where a confirmation every time would train
    /// the reader to dismiss the sheet without reading it — which is the way
    /// this kind of warning actually fails. It is a judgement baked into the
    /// app and it will age; keeping it small is what keeps it defensible.
    /// Anything absent from this list is not "suspicious", merely "not yet
    /// vouched for", and the sheet says so.
    static let alwaysAllowed: Set<String> = [
        "apple.com",
        "swift.org",
        "wikipedia.org",
        "github.com",
        "developer.mozilla.org",
        "w3.org",
        "ietf.org",
        "rfc-editor.org",
        "doi.org",
        "arxiv.org",
        "gutenberg.org"
    ]

    /// Matches the host itself and any subdomain of it, so
    /// `developer.apple.com` is covered by `apple.com` while
    /// `apple.com.example.net` — the lookalike this check exists to refuse —
    /// is not.
    static func isAllowlisted(_ url: URL) -> Bool {
        guard let host = url.host()?.lowercased() else { return false }
        return alwaysAllowed.contains {
            host == $0 || host.hasSuffix("." + $0)
        }
    }

    /// Whether opening `url` should stop and ask.
    ///
    /// `bookIsTrusted` is the reader's own "don't ask again for this book"
    /// decision, which outranks the built-in list in the permissive direction
    /// only — it can silence the sheet, never raise one.
    static func needsConfirmation(_ url: URL, bookIsTrusted: Bool) -> Bool {
        if bookIsTrusted { return false }
        return !isAllowlisted(url)
    }

    /// What the sheet names as the destination. The host is the part that
    /// actually decides where the reader ends up, so it leads; schemes with no
    /// host (`mailto:`, `file:`) fall back to the path, which is the
    /// meaningful part for them.
    static func destinationLabel(_ url: URL) -> String {
        if let host = url.host(), !host.isEmpty { return host }
        if url.isFileURL { return url.path }
        // `mailto:someone@example.com` keeps its address in the path.
        return url.absoluteString
    }
}
