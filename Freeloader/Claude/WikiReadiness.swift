import SwiftUI

// WikiReadiness — "the book's notes aren't all written yet" as a value.
//
// Reading is allowed the moment a book is imported, but the wiki takes
// minutes (WikiGenerator drips one chapter at a time). Anything grounded in
// the wiki — a Define, an Explain follow-up, a retention grade — therefore
// runs against whatever chapters happen to exist, and until ticket 31
// nothing said so; a thin answer read as the app being dumb.
//
// The whole affordance is one caption line, and it obeys the house rules for
// a whisper (LibraryView's "failures whisper, not shout"): secondary type, no
// icon, no button, no dismissal, gone by itself once the wiki completes.
//
// Decisions from ticket 31's grilling that are load-bearing here:
//
//   * The condition is BOOK-level, not chapter-level. Later chapters give
//     context on earlier ones, so an answer about chapter 2 really is thinner
//     while chapter 9 is unwritten — even though ContextAssembler asks Claude
//     to read "at minimum the current chapter's" notes.
//   * It is QUANTIFIED and FROZEN. The count tells the reader how much to
//     discount the answer (30 of 31 → trust it; 2 of 31 → excerpt-only), and
//     it is captured when the panel opens / the grade is requested, because
//     it describes THIS answer's grounding, not the state of the world a
//     minute later. Freezing also keeps a number from ticking beside prose
//     the reader is trying to read.
//   * It NEVER suppresses itself while the wiki is incomplete. The caption is
//     a property of each answer, not a notification; hiding it on the fifth
//     Define would make that answer look better-grounded than it is.
//   * `.unavailable` says nothing. If Claude is unreachable the ask itself
//     fails and the modals' own failure views speak — a note about notes
//     underneath a bigger failure is noise.

/// A frozen snapshot of how much of a book's wiki existed at one moment.
/// `nil` means there is nothing to say: wiki complete, absent, or Claude
/// unavailable (that failure speaks for itself).
struct WikiReadiness: Equatable, Sendable {
    let completed: Int
    let total: Int
    /// The build ended incomplete (chapters failed) rather than still
    /// running. Waiting won't improve the answer; only a relaunch retries.
    let stalled: Bool

    @MainActor
    static func snapshot(for book: Book?) -> WikiReadiness? {
        guard let book, let progress = WikiGenerator.shared.progress(for: book) else { return nil }
        guard progress.total > 0, progress.completed < progress.total else { return nil }
        switch progress.phase {
        case .generating:
            return WikiReadiness(completed: progress.completed, total: progress.total, stalled: false)
        case .failed:
            return WikiReadiness(completed: progress.completed, total: progress.total, stalled: true)
        case .done, .unavailable:
            return nil
        }
    }
}

/// The caption itself. Two registers, because "still being written" implies
/// "ask again later and it improves" — true while generating, a lie once the
/// build has stalled. No retry affordance in either: force-regenerate is wiki
/// health, deliberately left out of ticket 31.
struct WikiReadinessCaption: View {
    enum Role {
        /// Under a Define/Explain panel header.
        case answer
        /// Under a retention verdict, where an unfair "revisit" lands.
        case grading
    }

    let readiness: WikiReadiness
    var role: Role = .answer

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Text(text)
            .font(.system(size: 11.5))
            .foregroundStyle(ReadingPalette.inkFaded(scheme))
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityLabel(text)
    }

    private var text: String {
        let counted = "\(readiness.completed) of \(readiness.total) chapters"
        switch (role, readiness.stalled) {
        case (.answer, false):
            return "Book notes still being written — \(counted) ready. Answers lean on the passage more until they land."
        case (.answer, true):
            return "Book notes are incomplete — \(counted). Some couldn’t be written; a restart will retry."
        case (.grading, false):
            return "Graded against incomplete notes — \(counted) ready."
        case (.grading, true):
            return "Graded against incomplete notes — \(counted); some couldn’t be written."
        }
    }
}
