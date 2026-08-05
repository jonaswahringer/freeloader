import XCTest
@testable import Freeloader

/// The link resolver is pure and total, so it carries most of the feature's
/// correctness on its own: everything downstream trusts that a destination
/// which survived import is both safe and reachable.
final class BookLinksTests: XCTestCase {

    // MARK: Slugs

    func testSlugFollowsGitHubsHeadingRule() {
        XCTAssertEqual(BookLinks.slug("Runtime APIs"), "runtime-apis")
        XCTAssertEqual(BookLinks.slug("What's new?"), "whats-new")
        XCTAssertEqual(BookLinks.slug("C++ / Rust"), "c--rust")
        XCTAssertEqual(BookLinks.slug("snake_case and kebab-case"), "snake_case-and-kebab-case")
        XCTAssertEqual(BookLinks.slug("Ünicode Überschrift"), "ünicode-überschrift")
        XCTAssertEqual(BookLinks.slug("!!!"), "")
    }

    func testRepeatedHeadingsGetGitHubsNumericSuffix() {
        var taken: Set<String> = []
        XCTAssertEqual(BookLinks.uniqueSlug("Notes", taken: &taken), "notes")
        XCTAssertEqual(BookLinks.uniqueSlug("Notes", taken: &taken), "notes-1")
        XCTAssertEqual(BookLinks.uniqueSlug("Notes", taken: &taken), "notes-2")
        XCTAssertEqual(BookLinks.uniqueSlug("Other", taken: &taken), "other")
    }

    // MARK: The scheme whitelist

    func testOnlyTheFourSafeSchemesSurvive() {
        XCTAssertTrue(BookLinks.isSafe("https://example.com"))
        XCTAssertTrue(BookLinks.isSafe("http://example.com"))
        XCTAssertTrue(BookLinks.isSafe("mailto:someone@example.com"))
        XCTAssertTrue(BookLinks.isSafe("file:///Users/reader/notes.pdf"))

        XCTAssertFalse(BookLinks.isSafe("javascript:alert(1)"))
        XCTAssertFalse(BookLinks.isSafe("data:text/html;base64,PHNjcmlwdD4="))
        XCTAssertFalse(BookLinks.isSafe("about:blank"))
        // A relative reference is not "unsafe", but it is not openable either;
        // if the anchor table did not claim it, it must not survive.
        XCTAssertFalse(BookLinks.isSafe("#somewhere"))
        XCTAssertFalse(BookLinks.isSafe("../other.md"))
    }

    // MARK: The rewrite pass

    func testResolverRewritesKeepsAndDropsInOnePass() {
        let book = self.book(destinations: [
            "#practice",                 // resolvable
            "https://example.com/page",  // safe, stays external
            "#nowhere",                  // names nothing
            "javascript:alert(1)"        // never
        ])
        let resolved = BookLinks.resolvingLinks(
            in: book,
            anchors: ["#practice": BookAnchor(chapterIndex: 2, sectionIndex: 1)]
        )

        let spans = try? XCTUnwrap(resolved.chapters[0].sections[0].blocks[0].items[0].linkSpans)
        XCTAssertEqual(spans?.count, 2)
        guard case .internalTarget(let anchor, let fragment) = spans?[0].destination else {
            return XCTFail("first link should have resolved inside the book")
        }
        XCTAssertEqual(anchor, BookAnchor(chapterIndex: 2, sectionIndex: 1))
        XCTAssertEqual(fragment, "#practice", "the raw fragment must ride along")
        XCTAssertEqual(spans?[1].destination, .external(url: "https://example.com/page"))

        XCTAssertTrue(
            resolved.diagnostics.contains { $0.contains("1 internal, 1 external, 2 unresolved") },
            "the import report must admit what it dropped"
        )
    }

    func testAnItemLosingEveryLinkGoesBackToNil() {
        let resolved = BookLinks.resolvingLinks(
            in: book(destinations: ["#nowhere"]), anchors: [:]
        )
        XCTAssertNil(resolved.chapters[0].sections[0].blocks[0].items[0].linkSpans)
    }

    func testScopedAnchorsWinOverTheBookWideTable() {
        // Two files may each declare "## Overview"; a bare #overview means the
        // one in the reader's own chapter.
        let resolved = BookLinks.resolvingLinks(
            in: book(destinations: ["#overview"]),
            anchors: ["#overview": BookAnchor(chapterIndex: 7, sectionIndex: 0)],
            scoped: [0: ["#overview": BookAnchor(chapterIndex: 0, sectionIndex: 3)]]
        )
        let spans = resolved.chapters[0].sections[0].blocks[0].items[0].linkSpans
        guard case .internalTarget(let anchor, _) = spans?[0].destination else {
            return XCTFail("expected an internal target")
        }
        XCTAssertEqual(anchor, BookAnchor(chapterIndex: 0, sectionIndex: 3))
    }

    func testPercentEncodedDestinationsStillFindTheirAnchor() {
        let resolved = BookLinks.resolvingLinks(
            in: book(destinations: ["Getting%20Started.md"]),
            anchors: ["Getting Started.md": BookAnchor(chapterIndex: 1, sectionIndex: 0)]
        )
        let spans = resolved.chapters[0].sections[0].blocks[0].items[0].linkSpans
        guard case .internalTarget(let anchor, _) = spans?[0].destination else {
            return XCTFail("expected an internal target")
        }
        XCTAssertEqual(anchor.chapterIndex, 1)
    }

    /// One item carrying every destination, each over a one-character range —
    /// the resolver never looks at the ranges, only at the destinations.
    private func book(destinations: [String]) -> StructuredBook {
        let spans = destinations.enumerated().map { index, raw in
            LinkSpan(range: index..<(index + 1), destination: .external(url: raw))
        }
        let item = ContentBlockItem(
            marker: nil,
            text: String(repeating: "x", count: destinations.count),
            linkSpans: spans
        )
        return StructuredBook(
            title: "Fixture",
            author: nil,
            chapters: [StructuredChapter(title: "One", sections: [
                StructuredSection(title: nil, blocks: [
                    ContentBlock(kind: .paragraph, items: [item], label: nil)
                ])
            ])],
            diagnostics: []
        )
    }
}
