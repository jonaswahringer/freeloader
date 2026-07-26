import SwiftUI

// Ticket 33: find in book — Cmd+F across the whole book.
//
// The app could pace you, define a word, quiz you and walk you back five
// checkpoints, but it could not find a word you had already read. This file is
// the haystack and the needle; `SearchPanel.swift` is the surface, and
// ReadingView's Search extension is the landing.
//
// THE INDEX-SPACE PROBLEM (the one thing to get right here)
// ---------------------------------------------------------
// A "word index" means three different things in this codebase:
//
//   1. COLUMN index   — `ChapterLayout.words`, INCLUDING ticket 17's synthetic
//                       heading words. This is `cursor` and `ReadingPosition`.
//   2. SECTION-relative BODY index — what `Note`/`DiscussionThread` anchor on,
//                       resolved back to (1) at landing time by scanning for
//                       the section's first non-heading word.
//   3. Pre-layout approximate counts (`ResumeModal.approxBodyWordsBefore`).
//
// Search cannot use (1): resolving a hit to a column index would mean laying
// out every chapter, and `ChapterLayoutEngine`'s cache holds six. So hits are
// expressed in (2) — the same space notes already live in — and land through
// the same `sectionStart + wordIndex` resolution.
//
// That only works if this file's tokenization is EXACTLY the column's. It is,
// and the agreement is mechanical rather than lucky:
//
//   * `Bionic.buildParagraph` splits on the literal space and
//     `ChapterLayoutEngine.wordSlices` then drops the empty ranges — together
//     that is `split(separator: " ")` with empties omitted.
//   * `Bionic.buildCodeLine` builds a whole source line as ONE token, and the
//     layout appends exactly one word per code item.
//   * List markers, box labels and quote attributions are DECORATIONS, never
//     words — so they are not indexed, and must not be.
//   * Legacy (pre-ticket-20) sections with no blocks fall back to splitting
//     `legacyText` on blank lines, mirroring `ChapterBuilder.builtBlocks`.
//
// If any of those change, `tokenize(_:)` has to change with them or every
// cross-chapter landing quietly drifts. That is the failure mode to watch.

// MARK: - Tunables

enum SearchTunables {
    /// One letter matches most of a book; two is where a query starts meaning
    /// something.
    static let minQueryLength = 2
    /// Body hits kept per query. `the` finds thousands — the honest common
    /// case — so the list reports the total and shows the first slice rather
    /// than pretending to be complete (or scrolling forever).
    static let maxBodyHits = 200
    /// Snippet context, in words either side of the match.
    static let snippetWordsBefore = 6
    static let snippetWordsAfter = 12
    /// A code line is a single token and can be enormous; snippets clip it.
    static let maxTokenCharacters = 90
    /// Live-as-you-type, minus the thrash of matching every keystroke.
    static let debounce: Duration = .milliseconds(110)
    static let panelWidth: CGFloat = 330
}

// MARK: - The one colour search adds to the page

/// The match wash, in the SHELF's cool 218° rather than the page's amber.
///
/// Not merely to avoid a clash — though it would be one: the page already
/// spends amber on the pacing cursor, the selection wash and note underlines,
/// and a fourth amber treatment could not be told from the other three. Cool
/// carries the meaning the app already assigned it (see `LibraryPalette`):
/// warm is the book talking, cool is the app talking. A search match is the
/// app pointing at the book.
enum SearchPalette {
    static func matchWash(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.605, saturation: 0.55, brightness: 0.62).opacity(0.26)
            : Color(hue: 0.605, saturation: 0.42, brightness: 0.86).opacity(0.42)
    }
}

// MARK: - A hit

/// One match, expressed in the SECTION-RELATIVE BODY word space (see the file
/// note) so it lands through exactly the machinery a note jump uses.
struct SearchHit: Identifiable, Hashable, Sendable {
    enum Kind: Sendable {
        /// A chapter or section title. Ranked above body hits: typing a
        /// chapter's name is the fastest way to move around a book.
        case heading
        case body
        /// Inside a verbatim code listing — a whole source line is one token,
        /// so the match locates to line granularity.
        case code
    }

    let id: Int
    let chapterIndex: Int
    let chapterTitle: String
    let sectionIndex: Int
    let sectionTitle: String?
    /// Word offset within the section, headings excluded — the same anchor
    /// space `Note.wordIndex` uses.
    let wordIndex: Int
    /// Words the match spans (a phrase query can cross tokens).
    let wordLength: Int
    let kind: Kind
    /// Snippet, split so the matched run can be inked differently.
    let before: String
    let matched: String
    let after: String
}

struct SearchResults: Sendable {
    var hits: [SearchHit] = []
    /// Every body match found, before `maxBodyHits` clipped the list.
    var totalBodyMatches = 0

    var isClipped: Bool { totalBodyMatches > hits.filter { $0.kind != .heading }.count }
}

// MARK: - The index

/// Tokenized whole-book corpus. Built once per book per session, off the main
/// actor; searched per keystroke.
///
/// Cost check, worst real book (DDIA, 227K words): two `[String]` arrays of
/// ~227K small strings — Swift stores short strings inline, so this is a few
/// MB of array slots rather than 227K heap allocations. Matching is native
/// `String` contains/prefix/suffix over the pre-lowercased array, which is why
/// live-as-you-type is affordable at all: lowercasing per keystroke would not
/// be.
actor BookSearchIndex {
    private struct Section {
        let chapterIndex: Int
        let chapterTitle: String
        let sectionIndex: Int
        let sectionTitle: String?
        /// Original tokens, for reading back as a snippet.
        let tokens: [String]
        /// The same tokens lowercased once, for matching.
        let lowered: [String]
        /// Token spans belonging to code listings — usually empty, never many.
        let codeSpans: [Range<Int>]

        func isCode(_ i: Int) -> Bool { codeSpans.contains { $0.contains(i) } }
    }

    private var sections: [Section] = []
    /// Chapter titles are matched once per chapter, not once per section.
    private var chapterTitles: [Int: String] = [:]

    func reset() {
        sections.removeAll()
        chapterTitles.removeAll()
    }

    /// Add one chapter's value snapshot. Tokenizing happens here — on the
    /// actor's executor, off the main thread.
    func add(chapterIndex: Int, source: ChapterSource) {
        chapterTitles[chapterIndex] = source.title
        for (sectionIndex, section) in source.sections.enumerated() {
            let (tokens, codeSpans) = Self.tokenize(section)
            guard !tokens.isEmpty || section.title != nil else { continue }
            sections.append(Section(
                chapterIndex: chapterIndex,
                chapterTitle: source.title,
                sectionIndex: sectionIndex,
                sectionTitle: section.title,
                tokens: tokens,
                lowered: tokens.map { $0.lowercased() },
                codeSpans: codeSpans
            ))
        }
    }

    /// Reproduces the column's body-word sequence for one section EXACTLY —
    /// see the file note for why that is load-bearing rather than tidy.
    private static func tokenize(
        _ section: ChapterSource.Section
    ) -> (tokens: [String], codeSpans: [Range<Int>]) {
        var tokens: [String] = []
        var codeSpans: [Range<Int>] = []

        guard !section.blocks.isEmpty else {
            // Legacy fallback, mirroring `ChapterBuilder.builtBlocks`: a
            // pre-ticket-20 section splits into paragraphs on blank lines.
            for paragraph in section.legacyText.components(separatedBy: "\n\n")
            where !paragraph.isEmpty {
                tokens.append(contentsOf: paragraph.split(separator: " ").map(String.init))
            }
            return (tokens, codeSpans)
        }

        for block in section.blocks {
            switch block.kind {
            case .code:
                // One token per source line, kept whole (indentation and all),
                // exactly as `layoutCodeBlock` appends it.
                for item in block.items {
                    let start = tokens.count
                    tokens.append(item.text.isEmpty ? " " : item.text)
                    codeSpans.append(start..<tokens.count)
                }
            default:
                // Everything else flows as prose. Markers and labels are
                // decorations in the layout, so they are deliberately absent.
                for item in block.items {
                    tokens.append(contentsOf: item.text.split(separator: " ").map(String.init))
                }
            }
        }
        return (tokens, codeSpans)
    }

    // MARK: Matching

    func search(_ rawQuery: String) -> SearchResults {
        let query = rawQuery.lowercased().split(separator: " ").map(String.init)
        guard let first = query.first,
              rawQuery.trimmingCharacters(in: .whitespaces).count >= SearchTunables.minQueryLength
        else { return SearchResults() }

        var headings: [SearchHit] = []
        var body: [SearchHit] = []
        var total = 0
        var nextID = 0

        // Chapter titles come from their own table rather than from the
        // sections loop, so a chapter whose sections are all empty is still
        // findable by name — and so each title is considered exactly once
        // without a seen-set to get wrong.
        for chapterIndex in chapterTitles.keys.sorted() {
            let title = chapterTitles[chapterIndex]!
            guard matches(query, in: title.lowercased()) else { continue }
            headings.append(SearchHit(
                id: nextID, chapterIndex: chapterIndex, chapterTitle: title,
                sectionIndex: 0, sectionTitle: nil,
                wordIndex: 0, wordLength: 1, kind: .heading,
                before: "", matched: title, after: ""
            ))
            nextID += 1
        }

        for section in sections {
            // A title hit lands at the section's opening body word rather than
            // on the synthetic heading word itself, because every other
            // landing in this app deliberately steps off headings
            // (`nudgedAwayFromHeading`) and the title stays in view above.
            if let title = section.sectionTitle, matches(query, in: title.lowercased()) {
                headings.append(SearchHit(
                    id: nextID, chapterIndex: section.chapterIndex,
                    chapterTitle: section.chapterTitle,
                    sectionIndex: section.sectionIndex, sectionTitle: title,
                    wordIndex: 0, wordLength: 1, kind: .heading,
                    before: "", matched: title, after: ""
                ))
                nextID += 1
            }

            let lowered = section.lowered
            var i = 0
            while i < lowered.count {
                guard let length = matchLength(query, first: first, in: lowered, at: i) else {
                    i += 1
                    continue
                }
                total += 1
                if body.count < SearchTunables.maxBodyHits {
                    let (before, matched, after) = snippet(section, at: i, length: length)
                    body.append(SearchHit(
                        id: nextID, chapterIndex: section.chapterIndex,
                        chapterTitle: section.chapterTitle,
                        sectionIndex: section.sectionIndex,
                        sectionTitle: section.sectionTitle,
                        wordIndex: i, wordLength: length,
                        kind: section.isCode(i) ? .code : .body,
                        before: before, matched: matched, after: after
                    ))
                    nextID += 1
                }
                // Step past the match so a phrase can't re-match inside itself.
                i += length
            }
        }

        return SearchResults(hits: headings + body, totalBodyMatches: total)
    }

    /// Substring match over a whole title string.
    private func matches(_ query: [String], in haystack: String) -> Bool {
        haystack.contains(query.joined(separator: " "))
    }

    /// How many tokens the query spans starting at `i`, or nil for no match.
    ///
    /// A single-word query is a plain substring test, so `entrop` finds
    /// *entropy*, *entropic* and *Entropy* — and, because the test is a
    /// substring rather than an equality, trailing punctuation (`entropy,`)
    /// costs nothing. A phrase anchors its ends the same way and requires the
    /// words between to match whole, which makes it equivalent to a substring
    /// search over the tokens joined by spaces.
    private func matchLength(
        _ query: [String], first: String, in tokens: [String], at i: Int
    ) -> Int? {
        if query.count == 1 {
            return tokens[i].contains(first) ? 1 : nil
        }
        guard i + query.count <= tokens.count, tokens[i].hasSuffix(first) else { return nil }
        for j in 1..<(query.count - 1) where tokens[i + j] != query[j] { return nil }
        guard tokens[i + query.count - 1].hasPrefix(query[query.count - 1]) else { return nil }
        return query.count
    }

    private func snippet(
        _ section: Section, at i: Int, length: Int
    ) -> (before: String, matched: String, after: String) {
        let tokens = section.tokens
        let lo = max(0, i - SearchTunables.snippetWordsBefore)
        let hi = min(tokens.count, i + length + SearchTunables.snippetWordsAfter)
        let clip = { (text: String) -> String in
            text.count <= SearchTunables.maxTokenCharacters
                ? text
                : String(text.prefix(SearchTunables.maxTokenCharacters)) + "…"
        }
        return (
            before: (lo < i ? tokens[lo..<i].joined(separator: " ") + " " : ""),
            matched: clip(tokens[i..<(i + length)].joined(separator: " ")),
            after: (i + length < hi ? " " + clip(tokens[(i + length)..<hi].joined(separator: " ")) : "")
        )
    }
}

// MARK: - Controller

/// Owns the query, the index build and the results. Lives as long as the
/// reading view so closing and reopening the panel keeps both the query and
/// the built corpus — re-indexing a 227K-word book to search it twice would be
/// the wrong kind of thrift.
@MainActor
@Observable
final class BookSearchController {
    var query: String = ""
    private(set) var results = SearchResults()
    /// Bumped every time `results` is replaced. The page's highlight wash keys
    /// on THIS rather than on `query`, so the reading view re-evaluates once
    /// per settled result set instead of once per keystroke — tickets 21/22
    /// are the record of what a per-keystroke body evaluation costs here.
    private(set) var generation = 0
    /// The hit the reader last landed on, so the list can show where they are.
    var landedHitID: Int?

    private(set) var indexedChapters = 0
    private(set) var totalChapters = 0
    var isIndexing: Bool { indexedChapters < totalChapters }

    private let index = BookSearchIndex()
    private var indexBuilt = false

    /// Walks the book one chapter at a time, snapshotting on the main actor
    /// (SwiftData requires it) and handing each value snapshot to the actor to
    /// tokenize. The `Task.yield()` between chapters is the whole reason this
    /// can run while the reader is looking at the page: ticket 27 measured
    /// what flattening a whole book on the main thread does to this app.
    func buildIndex(for book: Book) async {
        guard !indexBuilt else { return }
        indexBuilt = true
        // A build cancelled half way (the reader closed the panel) leaves the
        // actor holding the chapters it did manage — re-entering without this
        // would add them a second time and every hit in them would appear
        // twice. Cheap to clear, expensive to debug.
        await index.reset()
        totalChapters = book.chapters.count
        for chapterIndex in 0..<totalChapters {
            if Task.isCancelled { indexBuilt = false; return }
            if let source = ChapterSource.snapshot(book: book, chapterIndex: chapterIndex) {
                await index.add(chapterIndex: chapterIndex, source: source)
            }
            indexedChapters = chapterIndex + 1
            await Task.yield()
        }
        await runSearch()
    }

    /// Debounced re-match. Called from the panel's `.task(id: query)`, so a
    /// new keystroke cancels the in-flight one before it ever reaches the
    /// actor.
    func search() async {
        guard !query.isEmpty else {
            results = SearchResults()
            generation += 1
            return
        }
        try? await Task.sleep(for: SearchTunables.debounce)
        guard !Task.isCancelled else { return }
        await runSearch()
    }

    private func runSearch() async {
        let current = query
        let found = await index.search(current)
        guard !Task.isCancelled, current == query else { return }
        results = found
        generation += 1
        landedHitID = nil
    }

    /// This chapter's hits, for the page's highlight wash.
    func hits(inChapter chapterIndex: Int) -> [SearchHit] {
        results.hits.filter { $0.chapterIndex == chapterIndex && $0.kind != .heading }
    }
}
