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
