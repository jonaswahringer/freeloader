import XCTest
@testable import Freeloader

final class ReadingPreferencesTests: XCTestCase {
    @MainActor
    func testCursorMagnificationDefaultsToEnabled() {
        XCTAssertTrue(ReadingTypeTunables.cursorMagnificationEnabled(for: nil))

        let book = Book(title: "Existing Book")
        book.readingPosition = ReadingPosition()

        XCTAssertTrue(ReadingTypeTunables.cursorMagnificationEnabled(for: book))
    }

    @MainActor
    func testCursorMagnificationUsesStoredPreference() {
        let book = Book(title: "Quiet Cursor Book")
        book.readingPosition = ReadingPosition(cursorMagnificationEnabled: false)

        XCTAssertFalse(ReadingTypeTunables.cursorMagnificationEnabled(for: book))
    }

    @MainActor
    func testPresentationModeDefaultsWithoutBook() {
        XCTAssertEqual(ReadingTypeTunables.presentationMode(for: nil), .page)
    }

    @MainActor
    func testPresentationModeInfersForFreshBook() {
        let book = Book(title: "Fresh Novel")
        book.readingPosition = ReadingPosition()
        let chapter = Chapter(index: 0, title: "Opening")
        chapter.sections = [
            BookSection(index: 0, blocks: [
                ContentBlock(kind: .paragraph, items: [
                    ContentBlockItem(text: """
                    Morning came without announcement. The lane was quiet, the \
                    kettle still warm, and the letter on the table had not \
                    been opened. She read the first line twice before the rest \
                    of the day could begin. Outside, the market assembled in \
                    its usual order: bread first, then fish, then the stall that \
                    sold ribbons no one admitted to wanting. A cart wheel \
                    squealed against stone. Someone laughed at a joke she \
                    could not hear. The room stayed still long enough for her \
                    to notice how rarely stillness arrived without being asked. \
                    When she finally stepped into the street, the air smelled \
                    of yeast and wet rope, and every face seemed occupied with \
                    errands too small to name and too necessary to postpone.
                    """)
                ])
            ])
        ]
        book.chapters = [chapter]

        XCTAssertEqual(ReadingTypeTunables.presentationMode(for: book), .focusStream)
    }

    @MainActor
    func testPresentationModeUsesStoredPreference() {
        let book = Book(title: "Focus Stream Book")
        book.readingPosition = ReadingPosition(presentationMode: "focusStream")

        XCTAssertEqual(ReadingTypeTunables.presentationMode(for: book), .focusStream)
    }

    @MainActor
    func testPresentationModeDegradesUnknownStoredValue() {
        // Stored raw so an unknown future value falls back instead of failing.
        let book = Book(title: "Future Mode Book")
        book.readingPosition = ReadingPosition(presentationMode: "hologram")

        XCTAssertEqual(ReadingTypeTunables.presentationMode(for: book), .page)
    }

    @MainActor
    func testTypographyPresetDefaultsAndPersistsTechnicalMode() {
        XCTAssertEqual(ReadingTypeTunables.typographyPreset(for: nil), .focused)

        let book = Book(title: "Technical Book")
        book.readingPosition = ReadingPosition(typographyPreset: "technical")

        XCTAssertEqual(ReadingTypeTunables.typographyPreset(for: book), .technical)
        XCTAssertLessThan(
            TypographyPreset.technical.renderedSize(25),
            TypographyPreset.focused.renderedSize(25)
        )
        XCTAssertEqual(
            TypographyPreset.technical.renderedMode(.meaning),
            .plain
        )
    }
}
