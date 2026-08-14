import Foundation

/// Chooses a book's opening layout before the reader has picked one.
///
/// Technical material — listings, display equations, dense numerics — belongs
/// on the page, where code panels, tables, and monospace lines keep their
/// shape. Continuous prose with only occasional digits is what Focus Stream was
/// built for.
enum PresentationModeInference {
    struct Profile: Sendable, Equatable {
        var codeBlocks = 0
        var codeLines = 0
        var codeWords = 0
        var formulas = 0
        var tables = 0
        var inlineCodeSpans = 0
        var proseWords = 0
        /// Prose tokens that contain at least one digit (`1929`, `3.1`, `v2`).
        var numericTokens = 0
    }

    @MainActor
    static func infer(for book: Book) -> PresentationMode {
        let profile = profile(for: book)
        if prefersPage(profile) { return .page }
        if prefersFocusStream(profile) { return .focusStream }
        return .page
    }

    static func profile(for book: Book) -> Profile {
        var profile = Profile()
        for chapter in book.chapters {
            for section in chapter.sections {
                accumulate(section: section, into: &profile)
            }
        }
        return profile
    }

    // MARK: - Rules

    private static func prefersPage(_ profile: Profile) -> Bool {
        let totalWords = profile.proseWords + profile.codeWords
        guard totalWords > 0 else { return false }

        // Technical evidence has to be substantial relative to the book.
        // Absolute counts made two one-line snippets, or a few dozen years in
        // a long history, outweigh thousands of words of ordinary prose.
        let codeShare = Double(profile.codeWords) / Double(totalWords)
        if profile.codeWords >= 8, codeShare >= 0.03 { return true }

        let proseThousands = max(Double(profile.proseWords) / 1_000, 0.25)
        let formulaRate = Double(profile.formulas) / proseThousands
        if profile.formulas >= 4, formulaRate >= 1 { return true }

        let tableRate = Double(profile.tables) / proseThousands
        if profile.tables >= 3, tableRate >= 0.5 { return true }

        let inlineCodeRate = Double(profile.inlineCodeSpans) / proseThousands
        if profile.inlineCodeSpans >= 8, inlineCodeRate >= 5 { return true }

        let numericDensity = Double(profile.numericTokens) / Double(profile.proseWords)
        return numericDensity >= 0.03
    }

    private static func prefersFocusStream(_ profile: Profile) -> Bool {
        guard profile.proseWords >= 120 else { return false }
        let numericDensity = Double(profile.numericTokens) / Double(profile.proseWords)
        return numericDensity < 0.03
    }

    // MARK: - Profiling

    private static func accumulate(section: BookSection, into profile: inout Profile) {
        guard !section.blocks.isEmpty else {
            let words = section.text.split { $0.isWhitespace }
            profile.proseWords += words.count
            profile.numericTokens += words.filter(containsDigit).count
            return
        }

        for block in section.blocks {
            switch block.kind {
            case .code:
                profile.codeBlocks += 1
                profile.codeLines += block.items.count
                profile.codeWords += block.items.reduce(0) {
                    $0 + $1.text.split { $0.isWhitespace }.count
                }
            case .table:
                profile.tables += 1
                countProse(block, into: &profile)
            default:
                countProse(block, into: &profile)
                for item in block.items where looksLikeFormula(item.text) {
                    profile.formulas += 1
                }
            }
        }
    }

    private static func countProse(_ block: ContentBlock, into profile: inout Profile) {
        for item in block.items {
            let words = item.text.split { $0.isWhitespace }
            profile.proseWords += words.count
            profile.numericTokens += words.filter(containsDigit).count
            profile.inlineCodeSpans += item.inlineCodeRanges?.count ?? 0
        }
    }

    private static func containsDigit(_ word: Substring) -> Bool {
        word.contains(where: \.isNumber)
    }

    /// Display equations land as quotes or short paragraphs in PDF imports.
    static func looksLikeFormula(_ text: String) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 4 else { return false }

        let hasEquationNumber = trimmed.range(
            of: #"\(\d+(\.\d+)*\)\s*$"#,
            options: .regularExpression
        ) != nil

        let letters = trimmed.filter(\.isLetter).count
        let nonSpace = trimmed.filter { !$0.isWhitespace }.count
        let symbols = nonSpace - letters - trimmed.filter(\.isNumber).count
        let mathSymbols = "∂∑∫√±×÷αβγδεζηθικλμνξοπρστυφχψωΓΔΘΛΞΠΣΦΨΩ"
        let hasMathSymbol = trimmed.contains { mathSymbols.contains($0) }
        let hasScript = trimmed.contains("^")
            || trimmed.contains("_")
            || trimmed.contains("{")
            || trimmed.contains("}")

        // A trailing parenthesised number is often a citation year, not an
        // equation number. It only counts when the line also looks like math.
        if hasEquationNumber, trimmed.contains("=") || hasMathSymbol || hasScript {
            return true
        }
        guard trimmed.contains("=") else { return false }
        if hasMathSymbol || hasScript { return true }
        return symbols >= 4
            && Double(symbols) >= 0.35 * Double(max(nonSpace, 1))
    }
}
