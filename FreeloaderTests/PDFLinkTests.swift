import XCTest
@testable import Freeloader

/// Only the pure half is unit-tested. Reading annotations is PDFKit's job and
/// mocking it would test the mock; what can go wrong on our side is the match
/// between the text PDFKit selects under a rectangle and the text the
/// extractor kept after joining lines and repairing hyphens.
final class PDFLinkTests: XCTestCase {
    func testExactLabelIsFound() {
        let range = PDFExtraction.linkRange(
            forLabel: "sysctl(3)", in: "Read sysctl(3) first."
        )
        XCTAssertEqual(range, 5..<14)
    }

    /// A PDF selection routinely comes back with the line break still in it.
    func testLabelSpanningALineBreakIsFoundAfterNormalization() {
        let range = PDFExtraction.linkRange(
            forLabel: "the whole\n   page", in: "Read the whole page before anything else."
        )
        XCTAssertEqual(range, 5..<19)
    }

    /// `blockify` repairs the hyphen a PDF used to break a word across lines;
    /// the annotation's label still carries it.
    func testHyphenatedLabelIsFoundAfterRepair() {
        let range = PDFExtraction.linkRange(
            forLabel: "distri- buted", in: "See distributed systems."
        )
        XCTAssertEqual(range, 4..<15)
    }

    func testAnUnfindableLabelIsDroppedRatherThanGuessedAt() {
        XCTAssertNil(
            PDFExtraction.linkRange(forLabel: "nowhere at all", in: "Read sysctl(3) first.")
        )
        XCTAssertNil(PDFExtraction.linkRange(forLabel: "", in: "Read sysctl(3) first."))
    }

    func testPageKeysAreDistinctAndCannotCollideWithAURL() {
        XCTAssertNotEqual(BookLinks.pageKey(3), BookLinks.pageKey(4))
        XCTAssertFalse(BookLinks.isSafe(BookLinks.pageKey(3)))
    }
}
