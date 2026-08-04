import XCTest
import SwiftUI
@testable import Freeloader

final class MarkdownRenderingTests: XCTestCase {
    func testSingleTitleDocumentPromotesH2HeadingsToChaptersAndKeepsH3Sections() throws {
        let book = try structure("""
        # Systems Handbook

        ## Runtime APIs

        Opening text.

        ### Errors

        Error text.

        ## Glossary

        Terms live here.
        """)

        XCTAssertEqual(book.title, "Systems Handbook")
        XCTAssertEqual(book.chapters.map(\.title), ["Runtime APIs", "Glossary"])
        XCTAssertEqual(book.chapters[0].sections.compactMap(\.title), ["Errors"])
    }

    func testMarkdownTableRetainsHeadersAndCells() throws {
        let book = try structure("""
        # APIs

        ## Families

        | Need | API | Notes |
        | --- | --- | --- |
        | Kernel info | sysctl(3) | Name tree |
        """)

        let table = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first { $0.kind == .table })
        XCTAssertEqual(table.items[0].columns, ["Need", "API", "Notes"])
        XCTAssertEqual(table.items[1].columns, ["Kernel info", "sysctl(3)", "Name tree"])
        XCTAssertEqual(
            table.items[1].text,
            "Need: Kernel info / API: sysctl(3) / Notes: Name tree"
        )
    }

    func testInlineCodeStoresCleanTextAndCharacterRange() throws {
        let book = try structure("""
        # APIs

        ## Calls

        Call `open()` and inspect `errno`.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "Call open() and inspect errno.")
        let ranges = try XCTUnwrap(item.inlineCodeRanges)
        XCTAssertEqual(ranges.count, 2)
        XCTAssertEqual(substring(item.text, in: ranges[0]), "open()")
        XCTAssertEqual(substring(item.text, in: ranges[1]), "errno")

        let built = Bionic.buildParagraph(
            item.text, size: 20, scheme: .dark,
            inlineCodeRanges: ranges
        )
        XCTAssertTrue(built.emphases.contains { $0.inlineCode })
    }

    /// A link whose label is inline code — the ordinary way to cite a man
    /// page — used to reach the page with its Markdown syntax intact.
    func testLinkWithBacktickedLabelKeepsOnlyItsLabel() throws {
        let book = try structure("""
        # APIs

        ## Families

        | Need | API | Notes |
        | --- | --- | --- |
        | Kernel info | [`sysctl(3)`](https://keith.github.io/xcode-man-pages/sysctl.3.html) | Read `hw.ncpu` |
        | Process info | libproc | See ([xnu `libproc.h`](https://github.com/apple-oss-distributions/xnu/blob/main/libproc.h)) |
        """)

        let table = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first { $0.kind == .table })
        XCTAssertEqual(
            table.items[1].columns, ["Kernel info", "sysctl(3)", "Read hw.ncpu"]
        )
        XCTAssertEqual(
            table.items[2].columns, ["Process info", "libproc", "See (xnu libproc.h)"]
        )
    }

    func testLinkLabelKeepsItsInlineCodeRangeInProse() throws {
        let book = try structure("""
        # APIs

        ## Calls

        Read [`sysctl(3)`](https://keith.github.io/xcode-man-pages/sysctl.3.html) first.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "Read sysctl(3) first.")
        let ranges = try XCTUnwrap(item.inlineCodeRanges)
        XCTAssertEqual(substring(item.text, in: ranges[0]), "sysctl(3)")
    }

    func testLinkDestinationMayContainParensAndBracketsSurvive() throws {
        let book = try structure("""
        # Refs

        ## Sources

        See [the page](https://en.wikipedia.org/wiki/Kernel_(operating_system)) and [1] alone.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "See the page and [1] alone.")
    }


    func testBulletListsUseVisibleBulletAndHangingIndent() throws {
        let book = try structure("""
        # Lists

        ## Glossary

        - first definition wraps onto another line
        - second definition
        """)

        let list = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first { $0.kind == .bulletList })
        XCTAssertEqual(list.items.map(\.marker), ["•", "•"])

        let spec = ColumnLayoutSpec(
            fontSize: 20, columnWidth: 600, dark: true
        )
        XCTAssertGreaterThan(spec.listGutter, spec.blockIndent)
    }

    func testTableLayoutBuildsGridAndFocusStreamRowMetadata() async throws {
        let block = ContentBlock(kind: .table, items: [
            ContentBlockItem(
                marker: nil, text: "Need / API / Notes",
                columns: ["Need", "API", "Notes"]
            ),
            ContentBlockItem(
                marker: nil,
                text: "Need: Kernel info / API: sysctl(3) / Notes: Name tree",
                columns: ["Kernel info", "sysctl(3)", "Name tree"]
            ),
        ], label: nil)
        let source = ChapterSource(
            id: UUID().uuidString, kicker: "APIs", title: "Families",
            sections: [ChapterSource.Section(
                title: nil, blocks: [block], wordCount: 6
            )]
        )
        let built = await ChapterBuilder.shared.built(
            for: source, size: 20, scheme: .dark, mode: .plain
        )
        let layout = await ChapterLayoutEngine.shared.layout(
            built,
            spec: ColumnLayoutSpec(
                fontSize: 20, columnWidth: 720, dark: true
            )
        )

        XCTAssertEqual(layout.tableRows.count, 1)
        XCTAssertEqual(layout.tableRows[0].headers, ["Need", "API", "Notes"])
        XCTAssertEqual(layout.tableRows[0].cells, ["Kernel info", "sysctl(3)", "Name tree"])
        XCTAssertTrue(layout.decorations.contains { decoration in
            if case .tableRow = decoration.kind { return true }
            return false
        })
        XCTAssertTrue(zip(layout.lines, layout.lines.dropFirst()).allSatisfy {
            $0.0.minY <= $0.1.minY
        })
    }

    /// A URL long enough to outrun its cell used to be placed at full width
    /// and drawn straight over the column beside it.
    func testLongTokenInTableCellStaysInsideItsColumn() async throws {
        let url = "https://github.com/apple-oss-distributions/xnu/blob/main/libsyscall/wrappers/libproc/libproc.h"
        let block = ContentBlock(kind: .table, items: [
            ContentBlockItem(
                marker: nil, text: "Need / API / Notes",
                columns: ["Need", "API", "Notes"]
            ),
            ContentBlockItem(
                marker: nil, text: "Process inspection / \(url) / macOS has no /proc",
                columns: ["Process inspection", url, "macOS has no /proc"]
            ),
        ], label: nil)
        let source = ChapterSource(
            id: UUID().uuidString, kicker: "APIs", title: "Families",
            sections: [ChapterSource.Section(title: nil, blocks: [block], wordCount: 8)]
        )
        let built = await ChapterBuilder.shared.built(
            for: source, size: 20, scheme: .dark, mode: .plain
        )
        let spec = ColumnLayoutSpec(fontSize: 20, columnWidth: 720, dark: true)
        let layout = await ChapterLayoutEngine.shared.layout(built, spec: spec)

        let dividers = layout.decorations.compactMap { decoration -> [CGFloat]? in
            if case .tableRow(_, let dividers) = decoration.kind { return dividers }
            return nil
        }.first
        let bounds = try XCTUnwrap(dividers)
        XCTAssertEqual(bounds.count, 2)

        // Every word sits wholly inside one column, padding included.
        let edges = [0] + bounds + [spec.columnWidth]
        for word in layout.words where !word.plain.isEmpty {
            let column = edges.lastIndex { word.frame.minX >= $0 - 0.5 } ?? 0
            XCTAssertLessThanOrEqual(
                word.frame.maxX, edges[min(column + 1, edges.count - 1)] + 0.5,
                "\"\(word.plain)\" overruns its column"
            )
        }
        // The URL was cut at its own seams, not dropped or left whole.
        XCTAssertTrue(layout.words.contains { $0.plain.hasPrefix("https:") })
        XCTAssertFalse(layout.words.contains { $0.plain == url })
    }

    func testColumnWidthsFollowContentAndFillTheMeasure() {
        let widths = ChapterLayoutEngine.distributedColumnWidths(
            natural: [90, 120, 900], total: 720, minimum: 62
        )
        XCTAssertEqual(widths.reduce(0, +), 720, accuracy: 0.01)
        XCTAssertTrue(widths.allSatisfy { $0 >= 62 })
        XCTAssertGreaterThan(widths[2], widths[1])
        XCTAssertGreaterThan(widths[1], widths[0])
        // The prose column takes the slack an even split would have wasted.
        XCTAssertGreaterThan(widths[2], 720 / 3)
    }

    func testColumnWidthsHoldTheFloorForAStarvedColumn() {
        let widths = ChapterLayoutEngine.distributedColumnWidths(
            natural: [20, 4000], total: 400, minimum: 62
        )
        XCTAssertEqual(widths.reduce(0, +), 400, accuracy: 0.01)
        XCTAssertEqual(widths[0], 62, accuracy: 0.01)
        XCTAssertEqual(widths[1], 338, accuracy: 0.01)
    }

    private func structure(_ markdown: String) throws -> StructuredBook {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(
            at: directory, withIntermediateDirectories: true
        )
        defer { try? FileManager.default.removeItem(at: directory) }
        let file = directory.appendingPathComponent("fixture.md")
        try markdown.write(to: file, atomically: true, encoding: .utf8)
        return try MarkdownImporter.structure(at: file)
    }

    private func substring(_ text: String, in range: Range<Int>) -> String {
        let start = text.index(text.startIndex, offsetBy: range.lowerBound)
        let end = text.index(text.startIndex, offsetBy: range.upperBound)
        return String(text[start..<end])
    }
}
