import Foundation

/// How the reading surface is arranged — a different axis from `ReadingMode`,
/// which decides how words are *emphasised*. The two compose: Focus Stream
/// renders the same built words (bolded or plain) that the page would.
///
/// - `page` is the original surface: one continuous scrollable column, the
///   amber cursor sweeping across it teleprompter-style.
/// - `focusStream` pins the active word to a fixed focal point (centered
///   horizontally, 30% down the surface) and streams the text *through* it —
///   the eye never travels; context lines above and below stay visible as
///   blurred, shaded atmosphere that sharpens when playback pauses.
///
/// Deliberately NOT part of `ColumnLayoutSpec`: both modes read the same
/// `ChapterLayout.words`, so switching costs no rebuild and pre-warming
/// (`BookPreparer`) needs no knowledge of it.
enum PresentationMode: String, CaseIterable, Sendable, Identifiable {
    case page
    case focusStream

    var id: String { rawValue }

    /// What the reader sees in the switcher — named for what they get.
    var label: String {
        switch self {
        case .page: "Page"
        case .focusStream: "Focus Stream"
        }
    }

    var help: String {
        switch self {
        case .page:
            "The full page — the cursor travels; you scroll and select freely."
        case .focusStream:
            "Words stream through one fixed point; context stays as a soft haze."
        }
    }

    /// What a book opens in when the stored value is missing or unrecognised.
    /// A nil preference is normally resolved by `PresentationModeInference`
    /// from the book's content; this is the safe last resort.
    static let fallback: PresentationMode = .page
}
