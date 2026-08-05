import XCTest
@testable import Freeloader

/// The importer run over the repository's real fixture folder rather than a
/// string built inside the test — the same thing `Tools/MarkdownProbe` checks,
/// and the only place the folder-book key space (cross-file paths, per-file
/// `#fragment` scoping) is exercised end to end.
final class MarkdownFixtureLinkTests: XCTestCase {
    func testDeclaredBookResolvesBothKindsOfLink() throws {
        let book = try MarkdownImporter.structure(at: Self.fixture)
        XCTAssertEqual(book.chapters.map(\.title), ["A Declared Book", "Origins", "Practice"])

        let spans = book.chapters[1].sections
            .flatMap(\.blocks).flatMap(\.items).compactMap(\.linkSpans).flatMap { $0 }
        let destinations = Set(spans.map(\.destination))

        XCTAssertTrue(destinations.contains(.external(url: "https://example.com")))
        XCTAssertTrue(destinations.contains(.external(url: "https://example.com/elsewhere")))

        // A cross-file path lands at the top of the chapter that file became.
        XCTAssertTrue(destinations.contains {
            guard case .internalTarget(let anchor, let fragment) = $0 else { return false }
            return fragment == "02-practice.md"
                && anchor == BookAnchor(chapterIndex: 2, sectionIndex: 0)
        }, "the cross-file link should point at the Practice chapter")

        // A bare fragment means the heading in THIS file.
        XCTAssertTrue(destinations.contains {
            guard case .internalTarget(let anchor, let fragment) = $0 else { return false }
            return fragment == "#first-principle" && anchor.chapterIndex == 1
        }, "the same-file anchor should stay inside Origins")
    }

    /// The stored text stays clean: a destination must never be printed as
    /// prose, and the image's alt text must not become a link.
    func testStoredTextNeverShowsADestination() throws {
        let book = try MarkdownImporter.structure(at: Self.fixture)
        let text = book.chapters.flatMap(\.sections).flatMap(\.blocks)
            .flatMap(\.items).map(\.text).joined(separator: " ")
        XCTAssertFalse(text.contains("https://example.com"))
        XCTAssertFalse(text.contains("02-practice.md"))
        XCTAssertTrue(text.contains("A map of the book"))

        let captions = book.chapters.flatMap(\.sections).flatMap(\.blocks)
            .filter { $0.kind == .caption }
        XCTAssertTrue(
            captions.flatMap(\.items).allSatisfy { $0.linkSpans == nil },
            "an image is not a link"
        )
    }

    /// Resolved relative to this file so the test does not depend on the
    /// working directory the test runner happens to use.
    private static var fixture: URL {
        URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()      // FreeloaderTests
            .deletingLastPathComponent()      // repo root
            .appendingPathComponent("Tools/MarkdownFixtures/DeclarativeBook")
    }
}
