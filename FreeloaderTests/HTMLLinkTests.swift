import XCTest
@testable import Freeloader

/// Driven through the public `plan(at:)` against `file://` fixtures, because
/// `parseArticle` is private and the offset arithmetic is only interesting
/// once whitespace normalization has actually run over it.
final class HTMLLinkTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(
            at: directory, withIntermediateDirectories: true
        )
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: directory)
    }

    /// The label's offset must survive whitespace collapsing. The two cases
    /// that break a naive implementation are a link after a run of newlines
    /// and a link that opens the paragraph.
    func testLabelRangesSurviveWhitespaceNormalization() async throws {
        let url = try write("article.html", """
        <html><body>
        <h1>Systems</h1>
        <h2>Sources</h2>
        <p>Read
             <a href="https://example.com/a">the page</a>
             before anything else.</p>
        <p><a href="https://example.com/b">Leading link</a> then prose.</p>
        </body></html>
        """)

        let book = try await HTMLImporter.plan(at: url).volumes[0].book
        let items = book.chapters[0].sections.flatMap(\.blocks).flatMap(\.items)

        let first = try XCTUnwrap(items.first { $0.text.hasPrefix("Read") })
        XCTAssertEqual(first.text, "Read the page before anything else.")
        let firstSpans = try XCTUnwrap(first.linkSpans)
        XCTAssertEqual(substring(first.text, in: firstSpans[0].range), "the page")

        let second = try XCTUnwrap(items.first { $0.text.hasPrefix("Leading") })
        XCTAssertEqual(second.text, "Leading link then prose.")
        let secondSpans = try XCTUnwrap(second.linkSpans)
        XCTAssertEqual(secondSpans[0].range.lowerBound, 0)
        XCTAssertEqual(substring(second.text, in: secondSpans[0].range), "Leading link")
    }

    func testSameFileFragmentResolvesToTheHeadingSectionItNames() async throws {
        let url = try write("article.html", """
        <html><body>
        <h1>Systems</h1>
        <h2>Overview</h2>
        <p>Jump to <a href="#practice">practice</a>.</p>
        <h2 id="practice">Practice</h2>
        <p>Here.</p>
        </body></html>
        """)

        let book = try await HTMLImporter.plan(at: url).volumes[0].book
        let spans = try XCTUnwrap(
            book.chapters[0].sections.flatMap(\.blocks).flatMap(\.items)
                .first { $0.text.hasPrefix("Jump") }?.linkSpans
        )
        guard case .internalTarget(let anchor, _) = spans[0].destination else {
            return XCTFail("a same-file fragment should resolve inside the book")
        }
        XCTAssertEqual(anchor, BookAnchor(chapterIndex: 0, sectionIndex: 1))
    }

    /// The chapter index must come from chapters that actually landed. Here
    /// the first entry is unreadable, so `three.html` is chapter 1, not 2.
    func testCrossFileLinkSurvivesAnArticleThatFailedToParse() async throws {
        // `broken.html` is deliberately never written: the fetch fails, the
        // catch in `plan` skips it, and the chapter indices must follow.
        _ = try write("two.html", """
        <html><body><h1>Two</h1><h2>S</h2>
        <p>See <a href="three.html">chapter three</a> and
        <a href="https://elsewhere.example/x">the web</a>.</p></body></html>
        """)
        _ = try write("three.html", "<html><body><h1>Three</h1><h2>S</h2><p>Body.</p></body></html>")
        // The shape `parseIndex` actually recognizes: a volume heading, then a
        // table whose SECOND cell holds each chapter link.
        let index = try write("index.html", """
        <html><head><title>A Site</title></head><body><h2>Volume 1</h2>
        <table>
          <tr><td>1</td><td><a href="broken.html">Broken</a></td></tr>
          <tr><td>2</td><td><a href="two.html">Two</a></td></tr>
          <tr><td>3</td><td><a href="three.html">Three</a></td></tr>
        </table></body></html>
        """)

        let plan = try await HTMLImporter.plan(at: index)
        let book = try XCTUnwrap(plan.volumes.first?.book)
        XCTAssertEqual(book.chapters.map(\.title), ["Two", "Three"])

        let spans = try XCTUnwrap(
            book.chapters[0].sections.flatMap(\.blocks).flatMap(\.items)
                .first { $0.text.hasPrefix("See") }?.linkSpans
        )
        XCTAssertEqual(spans.count, 2)
        guard case .internalTarget(let anchor, _) = spans[0].destination else {
            return XCTFail("a same-volume article link should resolve inside the book")
        }
        XCTAssertEqual(anchor.chapterIndex, 1, "chapter index follows what landed")
        guard case .external(let raw) = spans[1].destination else {
            return XCTFail("an off-site link must stay external")
        }
        XCTAssertEqual(raw, "https://elsewhere.example/x")
    }

    func testLinksInsideListingsAreNotCaptured() async throws {
        let url = try write("article.html", """
        <html><body><h1>Systems</h1><h2>Code</h2>
        <pre>curl <a href="https://example.com/a">https://example.com/a</a></pre>
        </body></html>
        """)

        let book = try await HTMLImporter.plan(at: url).volumes[0].book
        let code = try XCTUnwrap(
            book.chapters[0].sections.flatMap(\.blocks).first { $0.kind == .code }
        )
        XCTAssertTrue(code.items.allSatisfy { $0.linkSpans == nil })
    }

    private func write(_ name: String, _ html: String) throws -> URL {
        let url = directory.appendingPathComponent(name)
        try html.write(to: url, atomically: true, encoding: .utf8)
        return url
    }

    private func substring(_ text: String, in range: Range<Int>) -> String {
        let start = text.index(text.startIndex, offsetBy: range.lowerBound)
        let end = text.index(text.startIndex, offsetBy: range.upperBound)
        return String(text[start..<end])
    }
}
