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
}
