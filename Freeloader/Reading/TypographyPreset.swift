import Foundation

/// A page-density choice, separate from type size and pacing emphasis.
enum TypographyPreset: String, CaseIterable, Sendable, Identifiable {
    case focused
    case technical

    var id: String { rawValue }

    var label: String {
        switch self {
        case .focused: "Focused"
        case .technical: "Technical"
        }
    }

    var help: String {
        switch self {
        case .focused:
            "Large, spacious type for sustained focus."
        case .technical:
            "Smaller plain type, wider lines, and stronger headings for dense material."
        }
    }

    /// Technical material benefits from density even when the same nominal
    /// slider value is kept for another book.
    func renderedSize(_ selectedSize: CGFloat) -> CGFloat {
        switch self {
        case .focused: selectedSize
        case .technical: max(selectedSize * 0.80, 13)
        }
    }

    /// The technical preset promises regular-weight prose. The reader's
    /// emphasis choice remains stored and returns when Focused is selected.
    func renderedMode(_ selectedMode: ReadingMode) -> ReadingMode {
        self == .technical ? .plain : selectedMode
    }

    static let fallback: TypographyPreset = .focused
}
