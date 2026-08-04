import XCTest
import SwiftData
@testable import Freeloader

final class RetentionControllerTests: XCTestCase {
    private struct RateLimitedGrader: RetentionGrading {
        func grade(
            answer: String,
            isChapterEnd: Bool,
            context: AssembledContext
        ) async throws -> RetentionGrade {
            throw ClaudeError.processFailed(
                exitCode: 1,
                stderr: "rate limit reached"
            )
        }
    }

    private struct SuccessfulGrader: RetentionGrading {
        func grade(
            answer: String,
            isChapterEnd: Bool,
            context: AssembledContext
        ) async throws -> RetentionGrade {
            RetentionGrade(verdict: .nailed, feedback: "You kept the key idea.")
        }
    }

    @MainActor
    func testRateLimitedAnswerSurvivesCloseAndFreshModelContext() async throws {
        let schema = Schema([
            Book.self,
            LibraryCollection.self,
            Chapter.self,
            BookSection.self,
            ReadingPosition.self,
            DiscussionThread.self,
            ThreadMessage.self,
            Note.self,
            RetentionResult.self,
            RetentionDraft.self,
            QuizAttempt.self,
        ])
        let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
        let container = try ModelContainer(for: schema, configurations: [configuration])
        let firstContext = ModelContext(container)
        let book = Book(title: "Test Book")
        firstContext.insert(book)
        try firstContext.save()

        let controller = RetentionController(
            book: book,
            chapterIndex: 2,
            sectionIndex: 3,
            isChapterEnd: false,
            context: AssembledContext(
                workingDirectory: nil,
                systemPrompt: "test",
                contextBlock: "test"
            ),
            modelContext: firstContext,
            grader: RateLimitedGrader()
        )

        let answer = "The difficult idea was really about preserving intent across failure."
        controller.submit(answer)

        await fulfillment(of: [phaseExpectation(for: controller)], timeout: 1)
        guard case .failed(.claude) = controller.phase else {
            return XCTFail("Expected a Claude failure, got \(controller.phase)")
        }
        controller.cancel()
        try firstContext.save()

        let freshContext = ModelContext(container)
        let drafts = try freshContext.fetch(FetchDescriptor<RetentionDraft>())
        XCTAssertEqual(drafts.count, 1)
        XCTAssertEqual(drafts.first?.answer, answer)
        XCTAssertEqual(drafts.first?.chapterIndex, 2)
        XCTAssertEqual(drafts.first?.sectionIndex, 3)
    }

    @MainActor
    func testSuccessfulGradePromotesDraftToResult() async throws {
        let schema = Schema([
            Book.self,
            LibraryCollection.self,
            Chapter.self,
            BookSection.self,
            ReadingPosition.self,
            DiscussionThread.self,
            ThreadMessage.self,
            Note.self,
            RetentionResult.self,
            RetentionDraft.self,
            QuizAttempt.self,
        ])
        let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
        let container = try ModelContainer(for: schema, configurations: [configuration])
        let context = ModelContext(container)
        let book = Book(title: "Test Book")
        context.insert(book)
        try context.save()
        let controller = RetentionController(
            book: book,
            chapterIndex: 2,
            sectionIndex: 3,
            isChapterEnd: false,
            context: AssembledContext(
                workingDirectory: nil,
                systemPrompt: "test",
                contextBlock: "test"
            ),
            modelContext: context,
            grader: SuccessfulGrader()
        )

        controller.submit("A durable answer")
        await fulfillment(of: [feedbackExpectation(for: controller)], timeout: 1)

        XCTAssertEqual(try context.fetchCount(FetchDescriptor<RetentionDraft>()), 0)
        let results = try context.fetch(FetchDescriptor<RetentionResult>())
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.answer, "A durable answer")
        XCTAssertEqual(results.first?.verdict, RetentionVerdict.nailed.rawValue)
    }

    @MainActor
    private func phaseExpectation(for controller: RetentionController) -> XCTestExpectation {
        let expectation = expectation(description: "grading fails")
        Task { @MainActor in
            for _ in 0..<100 {
                if case .failed = controller.phase {
                    expectation.fulfill()
                    return
                }
                try? await Task.sleep(for: .milliseconds(5))
            }
        }
        return expectation
    }

    @MainActor
    private func feedbackExpectation(for controller: RetentionController) -> XCTestExpectation {
        let expectation = expectation(description: "grading succeeds")
        Task { @MainActor in
            for _ in 0..<100 {
                if case .feedback = controller.phase {
                    expectation.fulfill()
                    return
                }
                try? await Task.sleep(for: .milliseconds(5))
            }
        }
        return expectation
    }
}
