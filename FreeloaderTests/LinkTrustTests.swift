import XCTest
import SwiftData
@testable import Freeloader

final class LinkTrustTests: XCTestCase {
    private func url(_ string: String) throws -> URL {
        try XCTUnwrap(URL(string: string))
    }

    func testAllowlistCoversSubdomainsOfAListedHost() throws {
        XCTAssertTrue(LinkTrust.isAllowlisted(try url("https://swift.org/blog")))
        XCTAssertTrue(LinkTrust.isAllowlisted(try url("https://developer.apple.com/x")))
        XCTAssertTrue(LinkTrust.isAllowlisted(try url("https://en.wikipedia.org/wiki/Kernel")))
    }

    /// The lookalike this check exists to refuse: a listed host appearing as a
    /// PREFIX of somebody else's domain.
    func testLookalikeHostsAreNotAllowlisted() throws {
        XCTAssertFalse(LinkTrust.isAllowlisted(try url("https://apple.com.example.net/x")))
        XCTAssertFalse(LinkTrust.isAllowlisted(try url("https://notswift.org/x")))
        XCTAssertFalse(LinkTrust.isAllowlisted(try url("https://github.com.evil.co/x")))
    }

    func testAnUnlistedHostAsksBeforeOpening() throws {
        XCTAssertTrue(LinkTrust.needsConfirmation(
            try url("https://example.com/page"), bookIsTrusted: false
        ))
        XCTAssertFalse(LinkTrust.needsConfirmation(
            try url("https://swift.org/page"), bookIsTrusted: false
        ))
    }

    /// The reader's per-book answer silences the sheet for everything.
    func testTrustingTheBookSilencesEveryDestination() throws {
        XCTAssertFalse(LinkTrust.needsConfirmation(
            try url("https://example.com/page"), bookIsTrusted: true
        ))
        XCTAssertFalse(LinkTrust.needsConfirmation(
            try url("mailto:someone@example.com"), bookIsTrusted: true
        ))
    }

    /// Schemes with no host are not silently treated as trusted just because
    /// there is nothing to compare against the list.
    func testHostlessSchemesStillAsk() throws {
        XCTAssertTrue(LinkTrust.needsConfirmation(
            try url("mailto:someone@example.com"), bookIsTrusted: false
        ))
        XCTAssertTrue(LinkTrust.needsConfirmation(
            try url("file:///Users/reader/notes.pdf"), bookIsTrusted: false
        ))
    }

    /// "Don't ask again for this book" is worthless if it forgets. The flag
    /// must survive a fresh context, and an untouched book must still warn.
    @MainActor
    func testTrustSurvivesAFreshModelContext() throws {
        let schema = Schema([
            Book.self, LibraryCollection.self, Chapter.self, BookSection.self,
            ReadingPosition.self, DiscussionThread.self, ThreadMessage.self,
            Note.self, RetentionResult.self, RetentionDraft.self, QuizAttempt.self,
        ])
        let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
        let container = try ModelContainer(for: schema, configurations: [configuration])

        let context = ModelContext(container)
        let trusted = Book(title: "Trusted")
        let untouched = Book(title: "Untouched")
        context.insert(trusted)
        context.insert(untouched)
        let position = ReadingPosition()
        context.insert(position)
        trusted.readingPosition = position
        position.trustsExternalLinks = true
        try context.save()

        let reopened = ModelContext(container)
        let books = try reopened.fetch(FetchDescriptor<Book>())
        let reloadedTrusted = try XCTUnwrap(books.first { $0.title == "Trusted" })
        let reloadedUntouched = try XCTUnwrap(books.first { $0.title == "Untouched" })

        XCTAssertEqual(reloadedTrusted.readingPosition?.trustsExternalLinks, true)
        // A book nobody answered for has no position at all, and the nil must
        // read as "still ask" rather than as "trusted".
        XCTAssertNil(reloadedUntouched.readingPosition?.trustsExternalLinks)
        XCTAssertTrue(LinkTrust.needsConfirmation(
            try url("https://example.com/page"),
            bookIsTrusted: reloadedUntouched.readingPosition?.trustsExternalLinks ?? false
        ))
    }

    func testDestinationLabelNamesThePartThatDecidesWhereYouLand() throws {
        XCTAssertEqual(
            LinkTrust.destinationLabel(try url("https://example.com/a/b?c=d")), "example.com"
        )
        XCTAssertEqual(
            LinkTrust.destinationLabel(try url("file:///Users/reader/notes.pdf")),
            "/Users/reader/notes.pdf"
        )
        XCTAssertEqual(
            LinkTrust.destinationLabel(try url("mailto:someone@example.com")),
            "mailto:someone@example.com"
        )
    }
}
