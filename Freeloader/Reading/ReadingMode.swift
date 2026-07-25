import Foundation

/// How the reading page emphasises words — the app's most opinionated design
/// decision, and until ticket 29 there was no way to turn it off.
///
/// The three arms are deliberately a *ladder*, each one adding a single idea to
/// the one before it, which is what makes the switcher usable as an A/B rig for
/// judging tickets 25 and 26 rather than just an escape hatch:
///
/// - `plain` adds nothing — a serif page, no bolding. The control condition.
/// - `classic` adds ticket 04's flat prefix rule: bold length from character
///   count alone, the same three letters whether the word is "the" or
///   "entropy".
/// - `meaning` adds ticket 25's frequency weighting and ticket 26's clause
///   salience on top: bold length tracks how much a word means, then how much
///   it means *in its phrase*.
///
/// Deliberately NOT a set of independent toggles. Ticket 25's curve and ticket
/// 26's attenuation are one design — 26 measured that most of its own effect
/// was already delivered by 25 — so offering them separately would ask the
/// reader a question the evidence says is not theirs to answer.
enum ReadingMode: String, CaseIterable, Sendable, Identifiable {
    case plain
    case classic
    case meaning

    var id: String { rawValue }

    /// What the reader sees in the switcher. Named for what they get, not for
    /// the ticket that built it.
    var label: String {
        switch self {
        case .plain: "Plain"
        case .classic: "Classic"
        case .meaning: "Meaning"
        }
    }

    var help: String {
        switch self {
        case .plain: "No bolding — a plain serif page."
        case .classic: "Bold the first few letters of every word."
        case .meaning: "Bold by how much a word means in its phrase."
        }
    }

    /// Whether this mode bolds a prefix at all.
    var bolds: Bool { self != .plain }

    /// Whether bold length tracks meaning (tickets 25/26) rather than
    /// character count alone (ticket 04).
    var isMeaningWeighted: Bool { self == .meaning }

    /// What a book opens in before the reader has chosen. `meaning` because it
    /// is the app's actual thesis — the other two exist to be compared against
    /// it, not to hedge it.
    static let fallback: ReadingMode = .meaning
}
