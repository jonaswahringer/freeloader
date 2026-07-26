import SwiftUI

// The little amber affordance that surfaces when the reader selects words
// on the page (ticket 08). Ticket 10 adds `.note` — anchor a note to the
// selected passage (hidden in the sample chapter, where nothing persists).
// Ticket 34 adds `.copy`, and it sits last on purpose: the first three send
// the passage somewhere (to Claude, to your notes), copy takes it out of the
// app entirely.

enum SelectionAction {
    case define
    case explain
    case note
    case copy
    /// Tap-away / escape: clear the selection without acting on it.
    case dismiss
}

struct SelectionMenu: View {
    let scheme: ColorScheme
    /// False in the no-book sample chapter — notes need somewhere to live.
    var canNote: Bool = true
    /// Ticket 34: the copy item briefly says "Copied" instead. A copy that
    /// leaves no trace is indistinguishable from the ⌘C that did nothing at
    /// all, which was the original complaint — so the acknowledgement lives on
    /// the control that did the work rather than in a new floating caption.
    /// It covers the keystroke too: whenever ⌘C is available the menu is up.
    var copied: Bool = false
    let onAction: (SelectionAction) -> Void

    var body: some View {
        HStack(spacing: 0) {
            item("character.book.closed", "Define", .define)
            divider
            item("sparkles", "Explain", .explain)
            if canNote {
                divider
                item("bookmark", "Note", .note)
            }
            divider
            item(
                copied ? "checkmark" : "doc.on.doc",
                copied ? "Copied" : "Copy",
                .copy,
                // Reserve the wider of the two labels so acknowledging a copy
                // never resizes the capsule under the reader's cursor.
                widestLabel: "Copied"
            )
        }
        .background(.ultraThinMaterial, in: Capsule())
        .overlay(Capsule().strokeBorder(ReadingPalette.brand(scheme).opacity(0.35)))
        .shadow(color: .black.opacity(scheme == .dark ? 0.35 : 0.15), radius: 12, y: 4)
    }

    private var divider: some View {
        Rectangle()
            .fill(ReadingPalette.brand(scheme).opacity(0.25))
            .frame(width: 1, height: 15)
    }

    private func item(
        _ symbol: String, _ label: String, _ action: SelectionAction,
        widestLabel: String? = nil
    ) -> some View {
        Button {
            onAction(action)
        } label: {
            HStack(spacing: 5) {
                Image(systemName: symbol)
                    .font(.system(size: 10.5, weight: .semibold))
                    .contentTransition(.symbolEffect(.replace))
                ZStack {
                    if let widestLabel {
                        Text(widestLabel)
                            .font(.system(size: 12.5, weight: .semibold, design: .serif))
                            .hidden()
                    }
                    Text(label)
                        .font(.system(size: 12.5, weight: .semibold, design: .serif))
                }
            }
            .foregroundStyle(ReadingPalette.brand(scheme))
            .padding(.horizontal, 13)
            .frame(height: 32)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(label)
    }
}
