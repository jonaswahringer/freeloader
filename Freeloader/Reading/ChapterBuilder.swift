import SwiftUI

// Off-main-thread bionic text preparation with caching.
//
// Building the bionic AttributedString for a whole chapter is the expensive
// part of the reading view (per-word allocations across tens of thousands of
// words). This file makes it a pure, Sendable pipeline:
//
//   Chapter (SwiftData, main) → ChapterSource (value snapshot)
//        → ChapterBuilder.shared (actor, background) → BuiltChapter (cached)
//
// Cache key: (stable chapter id, font size, color scheme, reading mode).
// Neighbor chapters are prefetched so chapter switches hit the cache and feel
// instant.
//
// NOTE for ticket 05 (pagination): BuiltParagraph carries `wordRanges`
// (character offsets into `text`) so a page/cursor model can highlight a
// single word via `highlighting(wordIndex:color:)` without rebuilding the
// paragraph, and can split paragraphs across pages by word boundary.

/// Type sizes for the blocks that are NOT set at the reading size, as a
/// fraction of it.
///
/// Shared because two passes have to agree on them exactly: `ChapterBuilder`
/// draws the glyphs at this size and `ChapterLayoutEngine` measures the frames
/// they sit in. Where the two disagree, every word after the first sits in a box
/// wider or narrower than its own ink.
enum ReadingTypeScale {
    /// Notes at the foot of the page, and legends under a plate.
    static let aside: CGFloat = 0.82
    /// Verbatim code lines.
    static let code: CGFloat = 0.92
    /// Inline literals sit inside prose and should be distinct without gaining
    /// the visual weight of a fenced listing.
    static let inlineCode: CGFloat = 0.88
}

/// One chapter's link destinations, addressed by a small integer (ticket 48).
///
/// Words carry an `Int32` into this table and never a URL. A `String` on every
/// `LayoutWord` would put per-word heap traffic back into exactly the path that
/// was cleared to make the reading page cheap — and the overwhelming majority
/// of words are not links, so they should cost one optional word of storage.
///
/// Destinations are deduped, so the several words of one label share an id.
/// Two adjacent links to the same place merging into one run is harmless: they
/// activate identically. Two links to different places always get different
/// ids, so they never merge.
struct LinkTable: Sendable, Equatable {
    private(set) var destinations: [LinkDestination] = []
    private var ids: [LinkDestination: Int32] = [:]

    init() {}

    mutating func id(for destination: LinkDestination) -> Int32 {
        if let existing = ids[destination] { return existing }
        let next = Int32(destinations.count)
        destinations.append(destination)
        ids[destination] = next
        return next
    }

    subscript(id: Int32) -> LinkDestination? {
        destinations.indices.contains(Int(id)) ? destinations[Int(id)] : nil
    }
}

// MARK: - Bionic rendering (pure functions, callable off-main)

enum Bionic {
    /// Bold-prefix length for a word with `letters` significant characters.
    static func prefixCount(letters: Int) -> Int {
        switch letters {
        case ...0: 0
        case 1...3: 1
        case 4...5: 2
        case 6...8: 3
        default: Int((Double(letters) * 0.4).rounded(.up))
        }
    }

    /// Emphasis face for a built text unit (ticket 20). `.body` is the default
    /// bionic serif; `.quote` is the same bionic anchoring in an italic serif
    /// with softened ink — the indented, quiet quote treatment; `.aside` is the
    /// upright equivalent, for the matter a press sets a size down from the
    /// prose and expects the eye to skip unless it wants it — a note at the foot
    /// of the page, a legend under a plate. Code is NOT built here (it must
    /// never be bionic-bolded — see `buildCodeLine`).
    enum Emphasis {
        case body
        case quote
        case aside
    }

    /// Builds a bionic paragraph plus per-word character ranges.
    ///
    /// The convenience form for the callers that have no links to declare —
    /// legacy flattened text, table cells, the tests. It keeps a throwaway
    /// table rather than making every call site invent one.
    static func buildParagraph(
        _ paragraph: String,
        size: CGFloat,
        scheme: ColorScheme,
        emphasis: Emphasis = .body,
        mode: ReadingMode = .fallback,
        terms: TermWeights = .none,
        inlineCodeRanges: [Range<Int>] = [],
        strongRanges: [Range<Int>] = []
    ) -> BuiltParagraph {
        var unused = LinkTable()
        return buildParagraph(
            paragraph, size: size, scheme: scheme, emphasis: emphasis, mode: mode,
            terms: terms, inlineCodeRanges: inlineCodeRanges,
            strongRanges: strongRanges, linkSpans: [], links: &unused
        )
    }

    static func buildParagraph(
        _ paragraph: String,
        size: CGFloat,
        scheme: ColorScheme,
        emphasis: Emphasis = .body,
        mode: ReadingMode = .fallback,
        terms: TermWeights = .none,
        inlineCodeRanges: [Range<Int>] = [],
        strongRanges: [Range<Int>] = [],
        linkSpans: [LinkSpan],
        links: inout LinkTable
    ) -> BuiltParagraph {
        // Quotes read quieter: the bold anchor uses the faded ink, the tail a
        // further-softened ink, and the whole run is italic serif. Asides are
        // quieter still, and upright.
        let ink = emphasis == .body
            ? ReadingPalette.ink(scheme) : ReadingPalette.inkFaded(scheme)
        let faded = emphasis == .body
            ? ReadingPalette.inkFaded(scheme)
            : ReadingPalette.inkFaded(scheme).opacity(emphasis == .quote ? 0.82 : 0.7)
        let italic = emphasis == .quote
        var result = AttributedString()
        var wordRanges: [Range<Int>] = []
        var offset = 0
        let words = paragraph.split(separator: " ", omittingEmptySubsequences: false)
        // Ticket 26: settled for the paragraph in one pass, because a word's
        // bold length depends on the clause it sits in.
        let emphases = wordEmphases(for: words, mode: mode, terms: terms)
        var settledEmphases: [WordEmphasis] = []
        wordRanges.reserveCapacity(words.count)
        settledEmphases.reserveCapacity(words.count)
        for (i, word) in words.enumerated() {
            if i > 0 {
                var gap = AttributedString(" ")
                gap.font = .system(size: size, design: .serif)
                gap.kern = size * 0.28
                result += gap
                offset += 1
            }
            let count = word.count
            let wordRange = offset..<(offset + count)
            wordRanges.append(wordRange)
            let isInlineCode = inlineCodeRanges.contains { $0.overlaps(wordRange) }
            // A word belongs to the link whose label covers it. Ranges are the
            // same character space `inlineCodeRanges` uses, so a word can be
            // both — a linked man-page name is the ordinary case.
            let linkID = linkSpans.first { $0.range.overlaps(wordRange) }
                .map { links.id(for: $0.destination) }
            if isInlineCode {
                // Inline code keeps its mono face and chip: that is the
                // stronger typographic claim, and the link still registers its
                // id so the rule is drawn beneath and the word activates.
                let codeEmphasis = WordEmphasis(
                    boldCount: 0, headInk: 1, salience: 0, inlineCode: true,
                    linkID: linkID
                )
                settledEmphases.append(codeEmphasis)
                result += inlineCodeWord(String(word), size: size, scheme: scheme)
            } else {
                // A word the author wrote bold stays bold, whole — the same
                // treatment a chosen salient word gets, so the measurer needs
                // nothing new. The bionic prefix stands down: an author's
                // emphasis already does everything the anchor would, louder.
                // Applies in Plain mode too, because it is the source's
                // formatting, not ours.
                let sourceStrong = strongRanges.contains { $0.overlaps(wordRange) }
                let settled = sourceStrong
                    ? settle(
                        word: String(word),
                        boldLetters: significantLetters(in: String(word)),
                        headInk: 1, salience: emphases[i].salience
                    )
                    : emphases[i]
                settledEmphases.append(settled.withLink(linkID))
                // A link is prose, so it keeps its bionic anchor and only
                // changes ink — the reading rhythm must not shift under it.
                result += bionicWord(
                    String(word), emphasis: settled, size: size,
                    ink: linkID == nil ? ink : ReadingPalette.linkInk(scheme),
                    faded: linkID == nil ? faded : ReadingPalette.linkInkFaded(scheme),
                    italic: italic
                )
            }
            offset += count
        }
        return BuiltParagraph(
            text: result, wordRanges: wordRanges, emphases: settledEmphases
        )
    }

    private static func inlineCodeWord(
        _ word: String, size: CGFloat, scheme: ColorScheme
    ) -> AttributedString {
        var attr = AttributedString(word)
        attr.font = .system(size: size * ReadingTypeScale.inlineCode, design: .monospaced)
        attr.foregroundColor = ReadingPalette.inlineCodeInk(scheme)
        attr.backgroundColor = ReadingPalette.inlineCodeFill(scheme)
        return attr
    }

    /// Builds one verbatim code line as a SINGLE monospaced word (ticket 20):
    /// NO bionic bolding (nonsense on code — ticket 15), indentation preserved,
    /// no reflow. Kept whole so the source line's spacing survives exactly; the
    /// reader can still click the line to scrub/select it, and the pacing cursor
    /// skips code runs (see ReadingView.advance). The single wordRange spans the
    /// whole line so windowing/selection still address it.
    static func buildCodeLine(
        _ line: String, size: CGFloat, scheme: ColorScheme
    ) -> BuiltParagraph {
        let faded = ReadingPalette.inkFaded(scheme)
        // A visible placeholder keeps a blank line in a listing occupying a row
        // (and gives it a non-empty word frame to sit on) without printing ink.
        let text = line.isEmpty ? " " : line
        var attr = AttributedString(text)
        attr.font = .system(size: size * ReadingTypeScale.code, design: .monospaced)
        attr.foregroundColor = faded
        // No bold anchor at all, so the measurer must not put one back.
        return BuiltParagraph(
            text: attr, wordRanges: [0..<text.count],
            emphases: [WordEmphasis(boldCount: 0, headInk: 1, salience: 0)]
        )
    }

    /// One word of a quote's citation (ticket 39).
    ///
    /// Styled here rather than in the renderer for the same reason code lines
    /// are: `WordGlyph` draws whatever `AttributedString` it is handed, so the
    /// look and the CoreText measurement come from one description instead of
    /// two that have to be kept in step. No bionic anchor — a citation is a
    /// name, not something the eye should be walked through.
    static func buildCitationWord(
        _ word: String, size: CGFloat, scheme: ColorScheme
    ) -> AttributedString {
        var attr = AttributedString(word)
        attr.font = .system(size: size, design: .serif).italic()
        attr.foregroundColor = ReadingPalette.inkFaded(scheme)
        return attr
    }

    /// Where a word's bold anchor ends and how strongly it is inked.
    ///
    /// The renderer and the CoreText measurer in `ChapterLayoutEngine.build`
    /// MUST agree on `boldEnd` or drawn glyphs drift out of their measured
    /// frames. Until ticket 26 that was guaranteed by emphasis being a pure
    /// function of the token, which let the measurer re-derive it from the
    /// bare word and cache widths under a raw-string key.
    ///
    /// Phrase salience broke that: the same word now bolds differently
    /// depending on the clause around it, so a raw-string width cache would
    /// hand the second "the" on a page the first one's width. The fix is to
    /// stop re-deriving — `boldCount` travels with the word in
    /// `BuiltParagraph.emphases`, and the measurer keys its cache on
    /// `(word, boldCount)`. There is now exactly one place that decides bold
    /// length, which is a stronger guarantee than the old two-sites-agree rule.
    ///
    /// `headInk` is renderer-only: ink does not change glyph widths, so it is
    /// free to vary without the measurer knowing.
    struct WordEmphasis: Sendable {
        /// Characters in the bold head.
        ///
        /// Deliberately an offset and not a `String.Index`: this value is
        /// settled against one String and then used to slice *other* String
        /// instances holding the same word (the renderer's, the measurer's).
        /// Swift indices are only valid for the collection that produced them
        /// — equal contents happen to make them interchangeable today, but a
        /// `Substring` of a larger string carries offsets into that larger
        /// string and would slice at wildly wrong positions, or trap.
        let boldCount: Int
        let headInk: Double
        /// The importance actually spent on this word, after clause
        /// attenuation. Carried so pacing can read the same number the ink
        /// does (ticket 26 decision 5) rather than recomputing an isolated one.
        let salience: Double

        /// True when Markdown declared this word (or part of it) as inline
        /// code. The layout pass uses the same flag to measure the monospace
        /// glyphs that were drawn here.
        let inlineCode: Bool

        /// Index into the chapter's `LinkTable` when this word sits inside a
        /// link label, nil otherwise (ticket 48). It rides on the emphasis
        /// rather than in a parallel array for the same reason `inlineCode`
        /// does: `wordSlices` already carries emphases word-by-word into the
        /// layout pass, and a second parallel array is a second thing that can
        /// fall out of step.
        let linkID: Int32?

        init(
            boldCount: Int, headInk: Double, salience: Double,
            inlineCode: Bool = false, linkID: Int32? = nil
        ) {
            self.boldCount = boldCount
            self.headInk = headInk
            self.salience = salience
            self.inlineCode = inlineCode
            self.linkID = linkID
        }

        func withLink(_ id: Int32?) -> WordEmphasis {
            WordEmphasis(
                boldCount: boldCount, headInk: headInk, salience: salience,
                inlineCode: inlineCode, linkID: id
            )
        }
    }

    /// Everything the emphasis curve needs about one word, gathered once so a
    /// paragraph's two passes (score, then settle) share a single feature
    /// lookup per word.
    private struct WordInk {
        let word: String
        /// Lowercased, edge-punctuation stripped — the form the frequency table
        /// and the book's term weighting are both keyed by.
        let normalized: String
        let letters: Int
        let features: WordFeatures
        /// Ticket 25's score for the word in isolation, before its clause has
        /// a say.
        let isolated: Double
    }

    /// Resolves the bold anchor of every word in one paragraph.
    ///
    /// Paragraph-at-a-time rather than word-at-a-time because ticket 26's
    /// clause peak is not knowable until every word in the clause has been
    /// scored — a word's emphasis is no longer a property of the word alone.
    static func wordEmphases(
        for words: [Substring], mode: ReadingMode = .fallback,
        terms: TermWeights = .none
    ) -> [WordEmphasis] {
        guard mode.bolds else {
            // Plain: no anchor anywhere. Because the settled split is what the
            // measurer now consumes (ticket 26), zeroing it here is the whole
            // implementation — nothing downstream can put a bold run back.
            return words.map {
                settle(word: String($0), boldLetters: 0, headInk: 1, salience: 1)
            }
        }
        guard mode.isMeaningWeighted else {
            // Ticket 04's flat table: no features, no clause, no attenuation.
            return words.map { word in
                let text = String(word)
                let letters = significantLetters(in: text)
                return settle(
                    word: text, boldLetters: prefixCount(letters: letters),
                    headInk: 1, salience: 1
                )
            }
        }
        let inks = words.map { word -> WordInk in
            let text = String(word)
            let features = WordFeatureStore.shared.features(for: text)
            return WordInk(
                word: text,
                normalized: WordFeatureStore.normalize(text),
                letters: significantLetters(in: text),
                features: features,
                isolated: features.importance(floor: EmphasisTunables.importanceFloor)
            )
        }
        // Ticket 26 (revised): emphasis is a DECISION, not a dial. The first
        // version spent importance as a continuum — bold length scaled smoothly
        // with meaning — and measured out at a 3.4× ink ratio between a
        // clause's best and worst word, which is too subtle to read as a
        // signal. So there are two treatments and nothing in between: a chosen
        // word gets every letter, everything else gets ticket 04's flat prefix,
        // exactly as the "Classic" arm renders it. Neither branch dims its ink.
        let chosen = fullHighlights(in: inks, terms: terms)
        return inks.indices.map { i in
            let ink = inks[i]
            let score = salience(of: ink, terms: terms)
            guard ink.letters > 0 else {
                return settle(word: ink.word, boldLetters: 0, headInk: 1, salience: score)
            }
            let full = chosen.contains(i) || isNumeral(ink)
            return settle(
                word: ink.word,
                boldLetters: full ? ink.letters : prefixCount(letters: ink.letters),
                headInk: 1,
                salience: score
            )
        }
    }

    /// A token whose significant characters are all digits.
    ///
    /// Numerals are bolded WHOLE. A bionic prefix works by anchoring the eye on
    /// the opening letters that let it predict the rest of the word, and a
    /// number has nothing to predict — every digit is independent, so
    /// "**10**,000" anchors the reader on a different quantity than the one
    /// written until the eye finishes the token.
    ///
    /// This is a rendering rule, not a salience one: numerals stay out of the
    /// sentence competition via `isEligible`, so a page number or a figure
    /// reference never spends one of a sentence's two highlights on itself.
    private static func isNumeral(_ ink: WordInk) -> Bool {
        !ink.normalized.isEmpty && ink.normalized.allSatisfy(\.isNumber)
    }

    /// How informative a word is, 0 … 1 (ticket 26, second revision).
    ///
    /// The better of two readings wins: how much this BOOK leans on the word
    /// (keyness) and how unusual the word is anywhere (ticket 25's rarity).
    /// Keyness is what tells `programming` from `ways` — they are equally rare
    /// to within 0.01 — and rarity is what lets a word the book never discusses
    /// still carry a sentence, as `painting` does.
    ///
    /// Rarity is skipped entirely for a word the frequency table could not
    /// resolve. Such a word is not known to be rare, only to be unlookuppable,
    /// and scoring it as rare is what made the previous revision highlight the
    /// table's 6k-word coverage gaps instead of the book's ideas.
    private static func salience(of ink: WordInk, terms: TermWeights) -> Double {
        let keyness = terms.keyness(of: ink.normalized)
        guard ink.features.resolution != .unknown else { return keyness }
        return max(ink.isolated, keyness)
    }

    /// Whether a word is even eligible to be highlighted.
    ///
    /// Grammar-class vetoes, because emphasis should land on what a sentence is
    /// ABOUT. `LightWords` covers the open-class words that carry no topic
    /// anyway (`ways`, `thing`, `use`, `figure`), which no frequency table and
    /// no part-of-speech tagger can catch — `ways` is a noun as much as
    /// `programming` is.
    private static func isEligible(_ ink: WordInk) -> Bool {
        // A two-letter word has no room for a bold/plain distinction to read,
        // and a token that does not start with a letter is a fragment: a
        // trailing contraction ("’ll"), a bullet, a bare operator.
        guard ink.normalized.count > 2, ink.normalized.first?.isLetter == true else {
            return false
        }
        guard !ink.features.isFunctionWord else { return false }
        guard ink.features.resolution != .numeric else { return false }
        guard !LightWords.contains(ink.normalized) else { return false }
        return !LightWords.isAdverbForm(ink.normalized)
    }

    /// Indices of the words to highlight in full, decided one sentence at a
    /// time.
    ///
    /// Sentence-relative rather than absolute, because that is what "important"
    /// means to a reader: `painting` is worth emphasis beside `programming` but
    /// `events` is not beside `exceptions`, and no fixed bar expresses that.
    /// The absolute floor still applies underneath, so a sentence with no idea
    /// in it highlights nothing rather than promoting its least-common word.
    private static func fullHighlights(
        in inks: [WordInk], terms: TermWeights
    ) -> Set<Int> {
        var chosen = Set<Int>()
        guard !inks.isEmpty else { return chosen }
        var start = 0
        for i in inks.indices {
            guard i == inks.count - 1 || endsSentence(inks[i].word) else { continue }
            chosen.formUnion(sentenceWinners(in: start...i, of: inks, terms: terms))
            start = i + 1
        }
        return chosen
    }

    private static func sentenceWinners(
        in range: ClosedRange<Int>, of inks: [WordInk], terms: TermWeights
    ) -> [Int] {
        let scored = range
            .filter { isEligible(inks[$0]) }
            .map { (index: $0, score: salience(of: inks[$0], terms: terms)) }
        guard let peak = scored.map(\.score).max(), peak > 0 else { return [] }
        let bar = max(
            EmphasisTunables.salienceFloor,
            peak * EmphasisTunables.sentencePeakRatio
        )
        return scored
            .filter { $0.score >= bar }
            .sorted { $0.score > $1.score }
            .prefix(EmphasisTunables.maxHighlightsPerSentence)
            .map(\.index)
    }

    /// Whether this token closes a sentence. Reads the punctuation run at the
    /// end of the token rather than its last character alone, so `events."` and
    /// `(routine?)` end sentences the way `events.` does.
    private static func endsSentence(_ word: String) -> Bool {
        for character in word.reversed() {
            if character.isLetter || character.isNumber { return false }
            if EmphasisTunables.sentenceTerminators.contains(character) { return true }
        }
        return false
    }

    /// Significant characters, counted off the RAW token (not the normalized
    /// form) so the walk in `settle` describes the same string.
    private static func significantLetters(in word: String) -> Int {
        word.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }.count
    }

    /// Walks `boldLetters` significant characters into the word to find how
    /// many characters the bold run covers.
    private static func settle(
        word: String, boldLetters k: Int, headInk: Double, salience: Double
    ) -> WordEmphasis {
        var boldCount = 0
        if k > 0 {
            var seen = 0
            for (offset, character) in word.enumerated() {
                if character.isLetter || character.isNumber { seen += 1 }
                if seen == k { boldCount = offset + 1; break }
            }
        }
        return WordEmphasis(boldCount: boldCount, headInk: headInk, salience: salience)
    }

    /// Where the bold head ends inside `word`. The one place an offset is
    /// turned back into an index, always against the string being sliced.
    static func boldEnd(of word: String, emphasis: WordEmphasis) -> String.Index {
        word.index(
            word.startIndex, offsetBy: emphasis.boldCount, limitedBy: word.endIndex
        ) ?? word.endIndex
    }

    /// Nudges the bold boundary onto the nearest permitted hyphenation break so
    /// the anchor ends where the reader's own syllable segmentation does. Only
    /// applies to all-letter words: break positions are indices into the
    /// letters-only form, so digits would put them out of register.
    private static func snapped(
        _ k: Int, letters: Int, breaks: [Int], word: String
    ) -> Int {
        guard EmphasisTunables.snapToSyllables, !breaks.isEmpty,
              word.allSatisfy({ $0.isLetter }) else { return k }
        var best = k
        var bestDistance = EmphasisTunables.snapDistance + 1
        for position in breaks where position < letters {
            let distance = abs(position - k)
            // Ties go to the shorter prefix: snapping should spend less ink,
            // not more.
            if distance < bestDistance || (distance == bestDistance && position < best) {
                best = position
                bestDistance = distance
            }
        }
        guard bestDistance <= EmphasisTunables.snapDistance else { return k }
        return min(max(best, EmphasisTunables.minimumBoldLetters), letters)
    }

    private static func bionicWord(
        _ word: String, emphasis: WordEmphasis,
        size: CGFloat, ink: Color, faded: Color, italic: Bool = false
    ) -> AttributedString {
        let split = boldEnd(of: word, emphasis: emphasis)
        var head = AttributedString(String(word[word.startIndex..<split]))
        head.font = italicized(.system(size: size, weight: .bold, design: .serif), italic)
        // Low-meaning words give up ink as well as length: a 1-of-2-letter bold
        // prefix on "of" is still half the word, so length alone can never make
        // the glue recede (ticket 25 decision 1).
        head.foregroundColor = emphasis.headInk >= 1
            ? ink : ink.opacity(emphasis.headInk)

        var tail = AttributedString(String(word[split...]))
        tail.font = italicized(.system(size: size, weight: .regular, design: .serif), italic)
        // The tail is faded because it sits *next to* a bold anchor — that
        // contrast is the whole ticket 04 effect. With no anchor (Plain mode,
        // or a token with no letters at all) fading it has nothing to
        // contrast against and would just dim the page uniformly, which is
        // not what "no emphasis" should look like.
        tail.foregroundColor = emphasis.boldCount > 0 ? faded : ink

        return head + tail
    }

    private static func italicized(_ font: Font, _ italic: Bool) -> Font {
        italic ? font.italic() : font
    }
}

// MARK: - Value snapshots (Sendable; safe to hand to the actor)

/// A plain-value snapshot of one chapter, taken from SwiftData on the main
/// thread. `id` must be stable for the lifetime of the chapter content.
struct ChapterSource: Sendable, Equatable {
    struct Section: Sendable, Equatable {
        let title: String?
        /// Typed content blocks (ticket 20). The reading path builds from these
        /// directly.
        let blocks: [ContentBlock]
        /// Flat-text fallback, populated ONLY when `blocks` is empty — a
        /// section from a pre-blocks (legacy) import whose typed structure was
        /// never extracted. `ChapterBuilder.builtBlocks` is its only reader.
        ///
        /// Ticket 27: this used to be filled unconditionally from
        /// `BookSection.text`, so opening any chapter flattened every one of
        /// its sections into a fresh string that a modern book then never
        /// read. The word count that the *other* callers actually wanted now
        /// comes from `wordCount` instead, counted in place.
        let legacyText: String
        /// Body words in this section, matching what `flatten` would yield.
        /// Cheap enough to take on the main thread at snapshot time.
        let wordCount: Int

        init(title: String?, blocks: [ContentBlock], legacyText: String = "", wordCount: Int) {
            self.title = title
            self.blocks = blocks
            self.legacyText = legacyText
            self.wordCount = wordCount
        }

        /// Snapshot of a stored section: typed blocks when it has them,
        /// otherwise the flat legacy text (and its count) as a fallback.
        init(title: String?, blocks: [ContentBlock], legacyTextIfNeeded: @autoclosure () -> String) {
            if blocks.isEmpty {
                let text = legacyTextIfNeeded()
                self.init(
                    title: title, blocks: blocks, legacyText: text,
                    wordCount: approxWordCount(text)
                )
            } else {
                self.init(
                    title: title, blocks: blocks,
                    wordCount: ContentBlock.approxWordCount(blocks)
                )
            }
        }
    }

    let id: String
    /// Identity of the owning book, for `BookTermWeights` (ticket 26). Defaults
    /// to empty so preview/sample sources need not supply one — an unregistered
    /// book simply weighs every term at 0 and emphasis falls back to rarity.
    var bookID: String = ""
    let kicker: String
    let title: String
    let sections: [Section]
}

struct BuiltParagraph: Sendable, Identifiable {
    // Stable enough within one BuiltChapter; paragraphs are addressed by
    // (section index, paragraph index) when precision matters.
    let id = UUID()
    let text: AttributedString
    /// Character offsets of each word inside `text` (gaps are 1 char).
    /// Used by the pacing cursor (ticket 05) to highlight without rebuilding.
    let wordRanges: [Range<Int>]
    /// The settled bold anchor of each word, parallel to `wordRanges`.
    ///
    /// Ticket 26 made emphasis depend on the surrounding clause, so it can no
    /// longer be re-derived from a word in isolation. It is decided once here
    /// and carried, which is what lets `ChapterLayoutEngine` measure the exact
    /// split that was drawn — see `Bionic.WordEmphasis`.
    let emphases: [Bionic.WordEmphasis]

    /// Returns `text` with one word's background set — the amber cursor.
    func highlighting(wordIndex: Int, color: Color) -> AttributedString {
        guard wordRanges.indices.contains(wordIndex) else { return text }
        var copy = text
        let range = wordRanges[wordIndex]
        let chars = copy.characters
        guard let start = chars.index(
            chars.startIndex, offsetBy: range.lowerBound, limitedBy: chars.endIndex
        ), let end = chars.index(
            start, offsetBy: range.count, limitedBy: chars.endIndex
        ) else { return text }
        copy[start..<end].backgroundColor = color
        return copy
    }
}

/// One built text unit inside a block: the bionic/mono paragraph the layout
/// engine measures, plus the list marker glyph to draw in the gutter (nil
/// outside lists).
struct BuiltItem: Sendable {
    let marker: String?
    let paragraph: BuiltParagraph
}

/// A typed content block with its items pre-built off-main (ticket 20). The
/// layout engine reads `kind`/`label` to choose the block's visual identity and
/// pacing, and lays out each item's `paragraph`.
struct BuiltBlock: Sendable {
    let kind: ContentBlockKind
    let label: String?
    let items: [BuiltItem]
    /// Table cells, including the header row. Empty for every other block and
    /// for legacy flattened tables.
    let tableCells: [[BuiltParagraph]]
    /// Plain headers used by Focus Stream's labeled-row fallback.
    let tableHeaders: [String]

    init(
        kind: ContentBlockKind, label: String?, items: [BuiltItem],
        tableCells: [[BuiltParagraph]] = [], tableHeaders: [String] = []
    ) {
        self.kind = kind
        self.label = label
        self.items = items
        self.tableCells = tableCells
        self.tableHeaders = tableHeaders
    }
}

struct BuiltSection: Sendable {
    let title: String?
    let blocks: [BuiltBlock]
}

struct BuiltChapter: Sendable {
    let sourceID: String
    let kicker: String
    let title: String
    let sections: [BuiltSection]
    /// Every destination this chapter's words point at (ticket 48). Chapter-
    /// scoped because the built chapter is the caching unit: an id means
    /// nothing outside the `BuiltChapter` that minted it.
    var links: LinkTable = LinkTable()
}

// MARK: - Builder actor with LRU cache

actor ChapterBuilder {
    static let shared = ChapterBuilder()

    struct Key: Hashable {
        let chapterID: String
        let size: CGFloat
        let dark: Bool
        /// Ticket 29: a mode change rewrites every bold run, so a build cached
        /// without it would serve Classic text to a Meaning reader.
        let mode: ReadingMode
    }

    private var cache: [Key: BuiltChapter] = [:]
    private var lru: [Key] = []
    // Holds a full slider sweep (13 sizes) of one chapter plus neighbors.
    // Ticket 29 added mode to the key, so the space is nominally 3× larger —
    // deliberately NOT compensated for. Flipping modes to compare them (the
    // A/B rig) costs 3 entries at one size, which fits with room to spare; only
    // sweeping the type slider *within* each mode would thrash, and that is not
    // a thing anyone does. Raising this trades real memory (a built chapter is
    // an AttributedString over tens of thousands of words) against a case that
    // does not occur.
    private let capacity = 24
    private var inFlight: [Key: Task<BuiltChapter, Never>] = [:]

    func built(
        for source: ChapterSource, size: CGFloat, scheme: ColorScheme,
        mode: ReadingMode = .fallback
    ) async -> BuiltChapter {
        let key = Key(
            chapterID: source.id, size: size, dark: scheme == .dark, mode: mode
        )
        if let hit = cache[key] {
            touch(key)
            return hit
        }
        if let task = inFlight[key] {
            return await task.value
        }
        let task = Task.detached(priority: .userInitiated) {
            Self.build(source: source, size: size, scheme: scheme, mode: mode)
        }
        inFlight[key] = task
        let result = await task.value
        inFlight[key] = nil
        store(result, at: key)
        return result
    }

    /// Warm the cache (e.g. adjacent chapters) without blocking anyone.
    func prefetch(
        _ source: ChapterSource, size: CGFloat, scheme: ColorScheme,
        mode: ReadingMode = .fallback
    ) async {
        _ = await built(for: source, size: size, scheme: scheme, mode: mode)
    }

    private func store(_ chapter: BuiltChapter, at key: Key) {
        cache[key] = chapter
        touch(key)
        while lru.count > capacity, let oldest = lru.first {
            lru.removeFirst()
            cache[oldest] = nil
        }
    }

    private func touch(_ key: Key) {
        if let i = lru.firstIndex(of: key) { lru.remove(at: i) }
        lru.append(key)
    }

    // Pure build; runs on a background executor via Task.detached.
    private static func build(
        source: ChapterSource, size: CGFloat, scheme: ColorScheme,
        mode: ReadingMode
    ) -> BuiltChapter {
        // Resolved once for the whole chapter: the first chapter of a book pays
        // a ~400ms pass over the book's text to build it, every later one hits
        // the cache. Safe here and nowhere else — this runs detached.
        let terms = BookTermWeights.shared.weights(for: source.bookID)
        // One table for the whole chapter, so an id read off any word resolves
        // against the same list no matter which section it came from.
        var links = LinkTable()
        var sections: [BuiltSection] = []
        sections.reserveCapacity(source.sections.count)
        for section in source.sections {
            sections.append(BuiltSection(
                title: section.title,
                blocks: builtBlocks(
                    for: section, size: size, scheme: scheme, mode: mode,
                    terms: terms, links: &links
                )
            ))
        }
        return BuiltChapter(
            sourceID: source.id,
            kicker: source.kicker,
            title: source.title,
            sections: sections,
            links: links
        )
    }

    /// Turns a section's typed blocks into built (measured-ready) blocks.
    ///
    /// LEGACY FALLBACK: a section imported before the extraction half of ticket
    /// 20 has an empty `blocks` array (its typed structure was never captured).
    /// Rather than render nothing, we fall back to paragraph-splitting the flat
    /// `text` exactly as the pre-ticket-20 reading path did — cheap and
    /// defensive. (A re-import is required to see real structure for those
    /// books; a legacy store whose `text` no longer survives migration simply
    /// renders empty, never crashes.)
    private static func builtBlocks(
        for section: ChapterSource.Section, size: CGFloat, scheme: ColorScheme,
        mode: ReadingMode, terms: TermWeights, links: inout LinkTable
    ) -> [BuiltBlock] {
        guard !section.blocks.isEmpty else {
            let paragraphs = section.legacyText
                .components(separatedBy: "\n\n")
                .filter { !$0.isEmpty }
                .map { BuiltItem(
                    marker: nil,
                    paragraph: Bionic.buildParagraph(
                        $0, size: size, scheme: scheme, mode: mode, terms: terms
                    )
                ) }
            return paragraphs.isEmpty
                ? []
                : [BuiltBlock(kind: .paragraph, label: nil, items: paragraphs)]
        }

        return section.blocks.map { block in
            let items: [BuiltItem]
            switch block.kind {
            case .code:
                // One verbatim monospace line per item — never bionic, never
                // reflowed (the pacing cursor skips the whole run).
                items = block.items.map { item in
                    BuiltItem(
                        marker: nil,
                        paragraph: Bionic.buildCodeLine(item.text, size: size, scheme: scheme)
                    )
                }
            case .quote:
                items = block.items.map { item in
                    BuiltItem(
                        marker: nil,
                        paragraph: Bionic.buildParagraph(
                            item.text, size: size, scheme: scheme,
                            emphasis: .quote, mode: mode,
                            inlineCodeRanges: item.inlineCodeRanges ?? [],
                            strongRanges: item.strongRanges ?? [],
                            linkSpans: item.linkSpans ?? [], links: &links
                        )
                    )
                }
            case .bulletList, .numberedList:
                items = block.items.map { item in
                    BuiltItem(
                        marker: block.kind == .bulletList ? "•" : item.marker,
                        paragraph: Bionic.buildParagraph(
                            item.text, size: size, scheme: scheme, mode: mode,
                            terms: terms,
                            inlineCodeRanges: item.inlineCodeRanges ?? [],
                            strongRanges: item.strongRanges ?? [],
                            linkSpans: item.linkSpans ?? [], links: &links
                        )
                    )
                }
            case .footnote, .caption:
                // A size down from the prose and quieter with it, so the eye
                // can pass over a note or a legend without being stopped by it —
                // and so the reader can tell, without reading a word, that this
                // is not the sentence they were in. The note's number rides in
                // `marker` and is drawn in the gutter, like a list's bullet.
                items = block.items.map { item in
                    BuiltItem(
                        marker: item.marker,
                        paragraph: Bionic.buildParagraph(
                            item.text, size: size * ReadingTypeScale.aside,
                            scheme: scheme, emphasis: .aside, mode: mode, terms: terms,
                            inlineCodeRanges: item.inlineCodeRanges ?? [],
                            strongRanges: item.strongRanges ?? [],
                            linkSpans: item.linkSpans ?? [], links: &links
                        )
                    )
                }
            case .table:
                // `items` is the readable labeled-row fallback used on narrow
                // pages. A separate cell matrix retains real columns on a page
                // with enough measure.
                let headers = block.items.first?.columns ?? []
                let fallbackItems: [ContentBlockItem]
                if headers.isEmpty {
                    fallbackItems = block.items
                } else {
                    fallbackItems = block.items.dropFirst().map { item in
                        let cells = item.columns ?? []
                        let labels = zip(headers, cells).map { "\($0): \($1)" }
                        return ContentBlockItem(
                            marker: nil,
                            text: labels.joined(separator: " / ")
                        )
                    }
                }
                items = fallbackItems.map { item in
                    BuiltItem(
                        marker: nil,
                        paragraph: Bionic.buildParagraph(
                            item.text, size: size, scheme: scheme, mode: mode,
                            terms: terms
                        )
                    )
                }
                let cells = block.items.compactMap(\.columns).map { row in
                    row.map {
                        Bionic.buildParagraph(
                            $0, size: size * 0.82, scheme: scheme,
                            mode: .plain, terms: terms
                        )
                    }
                }
                return BuiltBlock(
                    kind: block.kind, label: block.label, items: items,
                    tableCells: cells, tableHeaders: headers
                )
            case .paragraph, .box:
                items = block.items.map { item in
                    BuiltItem(
                        marker: nil,
                        paragraph: Bionic.buildParagraph(
                            item.text, size: size, scheme: scheme, mode: mode,
                            terms: terms,
                            inlineCodeRanges: item.inlineCodeRanges ?? [],
                            strongRanges: item.strongRanges ?? [],
                            linkSpans: item.linkSpans ?? [], links: &links
                        )
                    )
                }
            }
            return BuiltBlock(kind: block.kind, label: block.label, items: items)
        }
    }
}
