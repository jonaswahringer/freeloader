import Foundation
import Observation
import SwiftData
import SwiftUI
#if os(macOS)
import AppKit
#endif

/// Files Finder has handed the app, waiting for the shelf to pick them up.
///
/// A one-property mailbox rather than a direct call into the view, because the
/// two ends do not share a lifetime. On a cold launch — double-clicking a PDF
/// with Freeloader not running — AppKit delivers the URL before `LibraryView`
/// has ever appeared, so anything that reached for the view would find nothing
/// there and drop the file the reader just asked for. Left here instead, the
/// request simply waits: the shelf drains the mailbox when it appears, and
/// observes it for everything that arrives while the app is already open.
@MainActor
@Observable
final class FileOpenRequests {
    static let shared = FileOpenRequests()

    private(set) var pending: [URL] = []

    /// Files accepted a moment ago, so the same one arriving twice from two
    /// directions is opened once.
    ///
    /// It genuinely arrives twice: the app delegate is the cold-launch path and
    /// `onOpenURL` is the scene path, and a given open may ring both — or ring
    /// `onOpenURL` once per open window. Deduplicating on the way in is what
    /// keeps that plumbing detail from turning into two previews of one file.
    /// It forgets after `dedupeWindow` so deliberately reopening the same file
    /// a moment later still works, which is the whole reason this is a fading
    /// memory rather than a permanent set.
    private var acceptedRecently: Set<URL> = []

    private static let dedupeWindow: Duration = .seconds(2)

    private init() {}

    func offer(_ urls: [URL]) {
        let fresh = urls.filter { acceptedRecently.insert($0).inserted }
        guard !fresh.isEmpty else { return }
        pending.append(contentsOf: fresh)
        Task { [weak self] in
            try? await Task.sleep(for: Self.dedupeWindow)
            for url in fresh { self?.acceptedRecently.remove(url) }
        }
    }

    /// Removes and returns everything waiting. Draining is the caller's job so
    /// a request is never lost to a view that was mid-teardown when it landed.
    func take() -> [URL] {
        defer { pending = [] }
        return pending
    }
}

#if os(macOS)
/// Hands back the `NSWindow` a SwiftUI view is hosted in.
///
/// Needed because a Finder open raises a *new* window — `WindowGroup`'s
/// behaviour, not something the app asks for — so by the time the URL lands
/// there are several shelves listening and the first one to see it claims it.
/// Gating on "am I frontmost?" was the obvious fix and the wrong one: when the
/// file arrives while focus is in another app, no window is key, nothing
/// drains, and the request sits in the mailbox until the reader happens to
/// click the app. Deterministic claiming plus raising the claimant is the
/// version with no stall in it — whoever takes the file also comes forward.
struct HostWindowReader: NSViewRepresentable {
    let resolve: (NSWindow?) -> Void

    func makeNSView(context: Context) -> NSView {
        let view = NSView(frame: .zero)
        // The window is not attached during `makeNSView`; one runloop turn is.
        DispatchQueue.main.async { resolve(view.window) }
        return view
    }

    func updateNSView(_ nsView: NSView, context: Context) {
        DispatchQueue.main.async { resolve(nsView.window) }
    }
}
#endif

/// Deletes previews that outlived the reader that was showing them.
///
/// Once per launch, and the "once" is the entire point. A preview is normally
/// discarded when its reading view disappears; the only way one survives is a
/// crash or a force-quit mid-preview, and the book that leaves behind is
/// invisible — filtered out of every query — so nothing else would ever collect
/// it.
///
/// This lived in `LibraryView.task` first, which was wrong in a way that only
/// showed up on a real Mac: every Finder open spawns a *new window*, each with
/// its own `LibraryView`, so the sweep re-ran per window and cheerfully deleted
/// the preview another window was reading at that moment. Launch-scoped state
/// is what the rule actually is, so this is where it belongs.
@MainActor
enum PreviewSweep {
    private static var hasRun = false

    static func runOnce(in context: ModelContext) {
        guard !hasRun else { return }
        hasRun = true
        let abandoned = FetchDescriptor<Book>(predicate: #Predicate<Book> { $0.isPreview })
        guard let books = try? context.fetch(abandoned), !books.isEmpty else { return }
        for book in books { context.delete(book) }
        try? context.save()
    }
}
