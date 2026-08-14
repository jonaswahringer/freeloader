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

    /// A lead word the author wrote bold — "**SubscriptionInvalidator** runs
    /// daily" — must keep its emphasis: clean text, a recorded strong range,
    /// and a whole-word bold in the built paragraph even in Plain mode.
    func testAuthorBoldSurvivesImportAndBoldsTheWholeWord() throws {
        let book = try structure("""
        # Systems

        ## Jobs

        **SubscriptionInvalidator** runs daily at 01:00 UTC and __reverts__ them.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(
            item.text,
            "SubscriptionInvalidator runs daily at 01:00 UTC and reverts them."
        )
        let strong = try XCTUnwrap(item.strongRanges)
        XCTAssertEqual(strong.count, 2)
        XCTAssertEqual(substring(item.text, in: strong[0]), "SubscriptionInvalidator")
        XCTAssertEqual(substring(item.text, in: strong[1]), "reverts")

        let built = Bionic.buildParagraph(
            item.text, size: 20, scheme: .dark, mode: .plain, strongRanges: strong
        )
        XCTAssertEqual(
            built.emphases[0].boldCount, "SubscriptionInvalidator".count,
            "a source-bold word is bolded whole"
        )
        XCTAssertEqual(built.emphases[1].boldCount, 0, "plain words stay plain")
    }

    /// Italic markers are still erased without leaving a strong range behind.
    func testItalicIsStrippedWithoutBecomingStrong() throws {
        let book = try structure("""
        # Systems

        ## Jobs

        This stays *quiet* and _plain_ throughout.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "This stays quiet and plain throughout.")
        XCTAssertNil(item.strongRanges)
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


    // MARK: Links (ticket 48)

    func testExternalDestinationSurvivesImportOverItsLabel() throws {
        let book = try structure("""
        # Refs

        ## Sources

        Read [the page](https://example.com/a) before anything else.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        let spans = try XCTUnwrap(item.linkSpans)
        XCTAssertEqual(spans.count, 1)
        XCTAssertEqual(substring(item.text, in: spans[0].range), "the page")
        XCTAssertEqual(spans[0].destination, .external(url: "https://example.com/a"))
    }

    func testLinkTitleIsNotPartOfTheDestination() throws {
        let book = try structure("""
        # Refs

        ## Sources

        See [the page](https://example.com/a "Why this matters").
        """)

        let spans = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first?.linkSpans)
        XCTAssertEqual(spans[0].destination, .external(url: "https://example.com/a"))
    }

    /// A linked man-page name is both a link and inline code. Both treatments
    /// must survive, over the same characters.
    func testCodeLabelledLinkKeepsBothItsCodeRangeAndItsDestination() throws {
        let book = try structure("""
        # APIs

        ## Calls

        Read [`sysctl(3)`](https://example.com/sysctl) first.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "Read sysctl(3) first.")
        let code = try XCTUnwrap(item.inlineCodeRanges)
        let spans = try XCTUnwrap(item.linkSpans)
        XCTAssertEqual(code[0], spans[0].range)
        XCTAssertEqual(substring(item.text, in: spans[0].range), "sysctl(3)")
    }

    func testInternalAnchorResolvesToTheHeadingItNames() throws {
        let book = try structure("""
        # Handbook

        ## Runtime APIs

        Jump to [practice](#practice-notes) when ready.

        ## Practice Notes

        Here.
        """)

        let spans = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first?.linkSpans)
        XCTAssertEqual(
            spans[0].destination,
            .internalTarget(
                anchor: BookAnchor(chapterIndex: 1, sectionIndex: 0),
                fragment: "#practice-notes"
            )
        )
    }

    func testAnchorNamingNoHeadingIsDroppedRatherThanLeftDead() throws {
        let book = try structure("""
        # Handbook

        ## Runtime APIs

        Jump to [nowhere](#no-such-heading) when ready.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "Jump to nowhere when ready.", "the label stays as prose")
        XCTAssertNil(item.linkSpans)
    }

    func testScriptDestinationsNeverReachTheReader() throws {
        let book = try structure("""
        # Refs

        ## Sources

        Tap [here](javascript:alert(1)) now.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "Tap here now.")
        XCTAssertNil(item.linkSpans)
    }

    /// An image's destination points at bytes the importer never read, so its
    /// alt text must stay ordinary prose.
    func testImagesGetNoLinkSpan() throws {
        let book = try structure("""
        # Refs

        ## Sources

        Before ![a diagram](https://example.com/d.png) after.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "Before a diagram after.")
        XCTAssertNil(item.linkSpans)
    }

    func testDestinationWithParensSurvivesWholeAlongsideItsLabel() throws {
        let book = try structure("""
        # Refs

        ## Sources

        See [the page](https://en.wikipedia.org/wiki/Kernel_(operating_system)) and [1] alone.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "See the page and [1] alone.")
        let spans = try XCTUnwrap(item.linkSpans)
        XCTAssertEqual(spans.count, 1, "the bare [1] is not a link")
        XCTAssertEqual(
            spans[0].destination,
            .external(url: "https://en.wikipedia.org/wiki/Kernel_(operating_system)")
        )
    }

    func testScriptLinkLeavesNoStrayPunctuationBehind() throws {
        let book = try structure("""
        # Refs

        ## Sources

        A [script link](javascript:alert(1)) must never be followable.
        """)

        let item = try XCTUnwrap(book.chapters[0].sections
            .flatMap(\.blocks).first?.items.first)
        XCTAssertEqual(item.text, "A script link must never be followable.")
        XCTAssertNil(item.linkSpans)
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

    /// The carry from import through build to layout: every word of a label
    /// shares one id, and the id resolves to the destination the source wrote.
    func testMultiWordLabelSharesOneLinkIDThroughLayout() async throws {
        let layout = try await laidOut("""
        # Refs

        ## Sources

        Read [the whole page](https://example.com/a) before anything else.
        """)

        let linked = layout.words.filter(\.isLink)
        XCTAssertEqual(linked.map(\.plain), ["the", "whole", "page"])
        XCTAssertEqual(Set(linked.map(\.linkID)).count, 1, "one label, one id")
        XCTAssertEqual(layout.links.destinations.count, 1)

        let first = try XCTUnwrap(linked.first)
        XCTAssertEqual(
            layout.destination(ofWord: first.id), .external(url: "https://example.com/a")
        )
        let run = try XCTUnwrap(layout.linkRun(containing: first.id))
        XCTAssertEqual(run.count, 3)
        XCTAssertFalse(
            layout.words[run.upperBound].isLink, "the run stops at the label's edge"
        )
    }

    /// A URL too wide for the column is cut at its own seams. Every piece must
    /// keep the destination, or the second half of a wrapped link goes dead.
    func testWrappedURLKeepsItsDestinationOnEveryPiece() async throws {
        let url = "https://github.com/apple-oss-distributions/xnu/blob/main/libsyscall/wrappers/libproc/libproc.h"
        let layout = try await laidOut("""
        # Refs

        ## Sources

        See [\(url)](\(url)) for the header.
        """, columnWidth: 260)

        let linked = layout.words.filter(\.isLink)
        XCTAssertGreaterThan(linked.count, 1, "the label should have been split")
        XCTAssertEqual(Set(linked.map(\.linkID)).count, 1)
        for word in linked {
            XCTAssertEqual(layout.destination(ofWord: word.id), .external(url: url))
        }
    }

    /// Inline code and link-ness are orthogonal — a linked man-page name is
    /// both, and forcing an either/or would silently change magnification.
    func testCodeLabelledLinkIsBothInlineCodeAndALink() async throws {
        let layout = try await laidOut("""
        # APIs

        ## Calls

        Read [`sysctl(3)`](https://example.com/sysctl) first.
        """)

        let word = try XCTUnwrap(layout.words.first { $0.plain == "sysctl(3)" })
        XCTAssertEqual(word.role, .inlineCode)
        XCTAssertTrue(word.isLink)
        XCTAssertTrue(word.magnifies)
    }

    func testProseCarriesNoLinkState() async throws {
        let layout = try await laidOut("""
        # Refs

        ## Sources

        Nothing here points anywhere at all.
        """)

        XCTAssertTrue(layout.words.allSatisfy { !$0.isLink })
        XCTAssertTrue(layout.links.destinations.isEmpty)
    }

    private func laidOut(
        _ markdown: String, columnWidth: CGFloat = 720
    ) async throws -> ChapterLayout {
        let book = try structure(markdown)
        let chapter = try XCTUnwrap(book.chapters.first)
        let source = ChapterSource(
            id: UUID().uuidString, kicker: book.title, title: chapter.title,
            sections: chapter.sections.map {
                ChapterSource.Section(
                    title: $0.title, blocks: $0.blocks,
                    wordCount: ContentBlock.approxWordCount($0.blocks)
                )
            }
        )
        let built = await ChapterBuilder.shared.built(
            for: source, size: 20, scheme: .dark, mode: .plain
        )
        return await ChapterLayoutEngine.shared.layout(
            built,
            spec: ColumnLayoutSpec(fontSize: 20, columnWidth: columnWidth, dark: true)
        )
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

    /// Focus Stream renders code listings and display formulas whole; the
    /// layout records their word ranges so the stream can find them.
    func testCodeAndFormulaBlocksAreRecordedForFullStreamRender() async throws {
        let blocks = [
            ContentBlock(kind: .paragraph, items: [
                ContentBlockItem(text: "The model obeys the diffusion equation below.")
            ], label: nil),
            ContentBlock(kind: .code, items: [
                ContentBlockItem(text: "let d = sqrt(2 * kappa / omega)"),
                ContentBlockItem(text: "print(d)"),
            ], label: nil),
            ContentBlock(kind: .quote, items: [
                ContentBlockItem(text: "∂T/∂t = κ ∂^{2}T/∂z^{2}   (3.1)")
            ], label: nil),
            ContentBlock(kind: .quote, items: [
                ContentBlockItem(text: "An ordinary prose quotation streams like any other sentence.")
            ], label: nil),
        ]
        let source = ChapterSource(
            id: UUID().uuidString, kicker: "Thermal", title: "Model",
            sections: [ChapterSource.Section(
                title: nil, blocks: blocks,
                wordCount: ContentBlock.approxWordCount(blocks)
            )]
        )
        let built = await ChapterBuilder.shared.built(
            for: source, size: 20, scheme: .dark, mode: .plain
        )
        let layout = await ChapterLayoutEngine.shared.layout(
            built,
            spec: ColumnLayoutSpec(fontSize: 20, columnWidth: 720, dark: true)
        )

        let code = try XCTUnwrap(layout.fullBlocks.first { $0.kind == .code })
        XCTAssertEqual(
            layout.words[code.wordRange].map(\.plain),
            ["let d = sqrt(2 * kappa / omega)", "print(d)"]
        )
        XCTAssertTrue(layout.words[code.wordRange].allSatisfy { $0.role == .code })

        let formulas = layout.fullBlocks.filter { $0.kind == .formula }
        XCTAssertEqual(formulas.count, 1)
        let formula = try XCTUnwrap(formulas.first)
        XCTAssertEqual(
            layout.words[formula.wordRange].map(\.plain).joined(separator: " "),
            "∂T/∂t = κ ∂^{2}T/∂z^{2} (3.1)"
        )

        // Prose stays streamable: no full block claims the opening paragraph
        // or the prose quotation.
        let prose = try XCTUnwrap(layout.words.first { $0.plain == "diffusion" })
        XCTAssertNil(layout.fullBlock(containing: prose.id))
        let quoted = try XCTUnwrap(layout.words.first { $0.plain == "quotation" })
        XCTAssertNil(layout.fullBlock(containing: quoted.id))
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
