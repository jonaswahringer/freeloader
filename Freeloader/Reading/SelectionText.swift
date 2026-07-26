import Foundation
#if os(macOS)
import AppKit
#else
import UIKit
#endif

// Ticket 34: turning a selection back into text.
//
// The reading column is not text — it is individually positioned words, laid
// out after hyphenation repair, furniture stripping and block typing. Three
// features need the reader's selection as a string (Define/Explain's prompt,
// a note's excerpt, and now the pasteboard), and until this file they each
// wrote `words.map(\.plain).joined(separator: " ")` inline. That one-liner is
// wrong in two ways that only a paste makes visible: it emits a stray double
// space for every synthetic heading word a selection spans (ticket 17's
// zero-width stops carry `plain: ""`), and it flattens paragraphs and whole
// verbatim code lines into one run-on line.

extension ChapterLayout {
    /// The selected words as prose: paragraphs kept apart, code lines kept on
    /// their own lines, synthetic heading stops dropped.
    ///
    /// Deliberately reconstructed from the laid-out words rather than from the
    /// source `blocks`: what the reader dragged over is what the column drew,
    /// and the column is the only place the two agree after reflow.
    func passageText(in range: Range<Int>) -> String {
        let clamped = range.clamped(to: 0..<words.count)
        var out = ""
        var previous: LayoutWord?
        for word in words[clamped] where !word.isHeading {
            if let previous {
                out += Self.separator(after: previous, before: word)
            }
            out += word.plain
            previous = word
        }
        return out.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// What goes between two adjacent selected words. A structural boundary on
    /// the *earlier* word is what ends a paragraph — the pacing engine already
    /// resolved that for every word (ticket 18), so this needs no second
    /// classifier that could disagree with the one driving the cursor.
    private static func separator(after previous: LayoutWord, before next: LayoutWord) -> String {
        switch previous.pacing.boundary {
        case .paragraphEnd, .sectionEnd, .chapterEnd:
            return "\n\n"
        default:
            break
        }
        // A `.code` word is a whole verbatim line, not a word in a sentence
        // (ticket 20) — space-joining them would paste a shell script as prose.
        if previous.role == .code || next.role == .code { return "\n" }
        return " "
    }
}

/// The one place the app touches the system pasteboard.
enum Pasteboard {
    static func write(_ text: String) {
        guard !text.isEmpty else { return }
        #if os(macOS)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #else
        UIPasteboard.general.string = text
        #endif
    }
}
