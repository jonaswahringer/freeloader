import Foundation
import SwiftData

/// Ticket 24 — decides which subject icon a book wears when it has no
/// trustworthy cover image.
///
/// Two tiers, deliberately in this order:
///
/// 1. **Keyword pass** (`BookSubject.heuristic`) — free, instant, works on
///    iPad. Runs the moment a book appears on the shelf so a book never sits
///    there faceless waiting on a network call.
/// 2. **Wiki read** — one Claude call per book, *ever*, once that book's wiki
///    has files to read. The wiki knows what a book is actually about; titles
///    lie ("The Pragmatic Programmer" is lucky, "Designing Data-Intensive
///    Applications" less so). Result is written back with
///    `subjectSource == wikiSource` so it is never asked twice.
///
/// Cost posture matches the rest of the app: gated on `isAvailable`, one
/// one-shot call, `haiku` rather than `sonnet` (this is a ten-way
/// classification, not analysis), read-only tools, short timeout. On iPad tier
/// 2 simply never runs and the keyword guess stands.
@MainActor
@Observable
final class SubjectClassifier {
    static let shared = SubjectClassifier()

    /// Marks a subject as LLM-confirmed so it is classified once per book.
    static let wikiSource = "wiki"
    static let heuristicSource = "heuristic"

    private var inFlight: Set<PersistentIdentifier> = []

    /// Idempotent; safe to call on every library appearance.
    func ensureSubject(for book: Book) {
        if book.subjectRaw == nil {
            book.subjectRaw = BookSubject.heuristic(
                title: book.title,
                author: book.author,
                chapterTitles: book.chapters.sorted { $0.index < $1.index }.map(\.title)
            ).rawValue
            book.subjectSource = Self.heuristicSource
            try? book.modelContext?.save()
        }

        guard book.subjectSource != Self.wikiSource else { return }
        guard ClaudeService.shared.isAvailable else { return }
        guard let wikiID = book.wikiID else { return }

        // Only worth asking once there are notes to read; otherwise the model
        // would be guessing from the same title the keyword pass already saw.
        let files = BookWiki.availableFiles(wikiID: wikiID)
            .filter { $0.hasSuffix("-summary.md") }
        guard !files.isEmpty else { return }

        let id = book.persistentModelID
        guard !inFlight.contains(id) else { return }
        inFlight.insert(id)

        let request = Self.request(
            title: book.title,
            author: book.author,
            chapterTitles: book.chapters.sorted { $0.index < $1.index }.map(\.title),
            wikiID: wikiID,
            summaryFiles: files
        )

        Task { [weak book] in
            let subject = await Self.classify(request)
            inFlight.remove(id)
            guard let book, let subject else { return } // silent — retried next launch
            book.subjectRaw = subject.rawValue
            book.subjectSource = Self.wikiSource
            try? book.modelContext?.save()
        }
    }

    // MARK: Internals

    private struct Payload: Codable, Sendable {
        let subject: String
    }

    private static let schema: String = {
        let cases = BookSubject.allCases.map { "\"\($0.rawValue)\"" }.joined(separator: ",")
        return """
        {"type":"object","properties":{"subject":{"type":"string","enum":[\(cases)]}},\
        "required":["subject"],"additionalProperties":false}
        """
    }()

    private static let role = """
    You classify books onto a reader's shelf. You answer with exactly one \
    category from the allowed list and nothing else. When a book straddles two \
    categories, pick the one its own chapters spend the most pages on.
    """

    private static func request(
        title: String,
        author: String?,
        chapterTitles: [String],
        wikiID: UUID,
        summaryFiles: [String]
    ) -> ClaudeRequest {
        let catalogue = BookSubject.allCases
            .map { "- \($0.rawValue): \($0.label)" }
            .joined(separator: "\n")
        let chapters = chapterTitles.prefix(30)
            .map { "- \($0)" }
            .joined(separator: "\n")
        let notes = summaryFiles.prefix(4)
            .map { "- \($0)" }
            .joined(separator: "\n")

        var request = ClaudeRequest(prompt: """
        Book: “\(title)”\(author.map { " by \($0)" } ?? "")

        Chapters:
        \(chapters)

        Chapter summaries you can Read (relative paths from the working directory) — \
        read one or two before answering, they describe what the book actually covers:
        \(notes)

        Categories:
        \(catalogue)

        Which single category does this book belong on?
        """)
        request.systemPrompt = role
        request.workingDirectory = BookWiki.directory(for: wikiID)
        request.allowedTools = ["Read"]
        request.model = "haiku"
        request.maxTurns = 6
        request.timeout = 120
        request.jsonSchema = schema
        return request
    }

    private nonisolated static func classify(_ request: ClaudeRequest) async -> BookSubject? {
        do {
            let reply = try await ClaudeService.shared.run(request)
            let payload = try reply.decodeStructured(Payload.self)
            return BookSubject(rawValue: payload.subject)
        } catch {
            return nil
        }
    }
}
