import XCTest
@testable import Freeloader

final class PresentationModeInferenceTests: XCTestCase {
    func testLooksLikeFormulaRecognisesNumberedEquations() {
        XCTAssertTrue(
            PresentationModeInference.looksLikeFormula(
                "∂T/∂t = κ ∂^{2}T/∂z^{2}   (3.1)"
            )
        )
    }

    func testLooksLikeFormulaRejectsOrdinaryProse() {
        XCTAssertFalse(
            PresentationModeInference.looksLikeFormula(
                "The sea no longer needs a storm."
            )
        )
    }

    func testLooksLikeFormulaRejectsProseCitation() {
        XCTAssertFalse(
            PresentationModeInference.looksLikeFormula(
                "The approach follows the account given by Smith (2020)"
            )
        )
    }

    @MainActor
    func testContinuousProseOpensInFocusStream() {
        let book = Book(title: "Tidewater")
        let chapter = Chapter(index: 0, title: "One")
        chapter.sections = [
            BookSection(index: 0, blocks: [
                ContentBlock(kind: .paragraph, items: [
                    ContentBlockItem(text: proseSample)
                ])
            ])
        ]
        book.chapters = [chapter]

        XCTAssertEqual(PresentationModeInference.infer(for: book), .focusStream)
        XCTAssertEqual(ReadingTypeTunables.presentationMode(for: book), .focusStream)
    }

    @MainActor
    func testMostlyProseWithIncidentalCodeOpensInFocusStream() {
        let book = Book(title: "A Mostly Prose Book")
        let chapter = Chapter(index: 0, title: "One")
        chapter.sections = [
            BookSection(index: 0, blocks: [
                ContentBlock(kind: .paragraph, items: [
                    ContentBlockItem(
                        text: Array(repeating: proseSample, count: 20)
                            .joined(separator: "\n\n")
                    )
                ]),
                ContentBlock(kind: .code, items: [
                    ContentBlockItem(text: "print(\"hello\")")
                ]),
                ContentBlock(kind: .code, items: [
                    ContentBlockItem(text: "print(\"goodbye\")")
                ]),
            ])
        ]
        book.chapters = [chapter]

        XCTAssertEqual(PresentationModeInference.infer(for: book), .focusStream)
    }

    @MainActor
    func testLongProseWithOccasionalYearsOpensInFocusStream() {
        let book = Book(title: "A History")
        let chapter = Chapter(index: 0, title: "One")
        let datedParagraph = "In 1999 the harbor changed, but daily life carried on. "
            + Array(repeating: proseSample, count: 4).joined(separator: " ")
        chapter.sections = [
            BookSection(index: 0, blocks: [
                ContentBlock(kind: .paragraph, items: [
                    ContentBlockItem(
                        text: Array(repeating: datedParagraph, count: 50)
                            .joined(separator: "\n\n")
                    )
                ])
            ])
        ]
        book.chapters = [chapter]

        XCTAssertEqual(PresentationModeInference.infer(for: book), .focusStream)
    }

    @MainActor
    func testCodeHeavyBookOpensOnPage() {
        let book = Book(title: "Runtime")
        let chapter = Chapter(index: 0, title: "Boot")
        chapter.sections = [
            BookSection(index: 0, blocks: [
                ContentBlock(kind: .paragraph, items: [
                    ContentBlockItem(text: "Before the listing.")
                ]),
                ContentBlock(kind: .code, items: [
                    ContentBlockItem(text: "fn main() {"),
                    ContentBlockItem(text: "    println!(\"ok\");"),
                    ContentBlockItem(text: "}"),
                ]),
                ContentBlock(kind: .code, items: [
                    ContentBlockItem(text: "let x = 1;"),
                ]),
            ])
        ]
        book.chapters = [chapter]

        XCTAssertEqual(PresentationModeInference.infer(for: book), .page)
        XCTAssertEqual(ReadingTypeTunables.presentationMode(for: book), .page)
    }

    @MainActor
    func testNumericAcademicBookOpensOnPage() {
        let book = Book(title: "Thermal")
        let chapter = Chapter(index: 0, title: "Model")
        chapter.sections = [
            BookSection(index: 0, blocks: [
                ContentBlock(kind: .paragraph, items: [
                    ContentBlockItem(text: denseNumericSample)
                ]),
                ContentBlock(kind: .quote, items: [
                    ContentBlockItem(text: "T(z, t) = T_{0} + Γ z + A_{0} e^{-z/d}   (3.2)")
                ]),
            ])
        ]
        book.chapters = [chapter]

        XCTAssertEqual(PresentationModeInference.infer(for: book), .page)
    }

    private let proseSample = """
    She walked the quay at dawn while gulls argued over the last of the tide. \
    The town had always kept its own hours, and the harbour master still rang \
    the bell by habit even when no boat was due. A letter waited on the sill, \
    folded twice, smelling faintly of tar and rain. By the time the sun cleared \
    the warehouse roof, the lane had filled with the ordinary commerce of a \
    place that pretended nothing important ever happened there. Men carried \
    crates without looking up. A boy chased a hoop along the stones until his \
    mother called him back indoors. She read the first line of the letter again, \
    then the second, and understood that the quiet morning had been only a \
    pause before everything changed.
    """

    private let denseNumericSample = """
    We report 579 d of continuous record from a 24-node array installed in six \
    boreholes, decimated to 10 min and comprising 2.00 × 10^{6} samples. \
    Uncorrected, the array reproduces its own surface-temperature forcing at \
    depths where the physical annual signal has attenuated to below 1 mK, with \
    a whole-array RMSE of 45.7 mK against an independent reference string. \
    The correction reduces the whole-array RMSE to 10.6 mK, a factor of 4.3, \
    and yields R^{2} = 0.946 against the reference.
    """
}
