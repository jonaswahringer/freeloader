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
    func testPresentationModeDefaultsToPage() {
        XCTAssertEqual(ReadingTypeTunables.presentationMode(for: nil), .page)

        let book = Book(title: "Existing Book")
        book.readingPosition = ReadingPosition()

        XCTAssertEqual(ReadingTypeTunables.presentationMode(for: book), .page)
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
