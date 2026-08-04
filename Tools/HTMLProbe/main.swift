import Foundation
import SwiftData

/// Exercises the production HTML parser against a local, deterministic AOSA
/// shape. There is no network dependency: the same relative links a real index
/// uses resolve beneath this fixture directory.
@main
struct HTMLProbe {
    static func main() async throws {
        let arguments = Array(CommandLine.arguments.dropFirst())
        if arguments.first == "--live" {
            let value = arguments.dropFirst().first ?? "https://aosabook.org/en/"
            guard let url = URL(string: value) else { throw ProbeError.missingFixtureValue }
            let live = try await HTMLImporter.plan(at: url)
            let chapters = live.volumes.map { $0.book.chapters.count }
            precondition(live.collectionTitle == "AOSA")
            precondition(live.volumes.count >= 2)
            precondition(chapters.reduce(0, +) >= 40)
            print("Live HTML parsed: \(live.volumes.count) AOSA volumes, chapters \(chapters)")
            return
        }

        let argument = arguments.first
            ?? "Tools/HTMLFixtures/AOSA/index.html"
        let source = URL(fileURLWithPath: argument, relativeTo: URL(fileURLWithPath: FileManager.default.currentDirectoryPath))
        let plan = try await HTMLImporter.plan(at: source)

        precondition(plan.collectionTitle == "AOSA")
        precondition(plan.volumes.map(\.title) == ["AOSA Volume 1", "AOSA Volume 2"])
        precondition(plan.volumes.map { $0.book.chapters.count } == [1, 1])
        precondition(plan.volumes.flatMap { $0.book.chapters }.allSatisfy { $0.title != "Off-site chapter" })
        precondition(plan.volumes.flatMap { $0.book.chapters }.allSatisfy { !$0.title.contains("Buy this volume") })

        let distributed = try unwrap(plan.volumes.last)
        let chapter = try unwrap(distributed.book.chapters.first)
        precondition(chapter.title == "Scalable Web Architecture and Distributed Systems")
        precondition(chapter.sections.contains { $0.title == "1.1. Principles" })
        let blocks = chapter.sections.flatMap(\.blocks)
        for kind in [ContentBlockKind.quote, .bulletList, .numberedList, .code, .caption, .table] {
            precondition(blocks.contains { $0.kind == kind })
        }
        let text = blocks.flatMap(\.items).map(\.text).joined(separator: " ")
        precondition(text.contains("Pipelines compose") == false)
        precondition(!text.contains("buy another copy"))
        precondition(text.contains("Distributed systems make one promise: a request can cross a boundary."))
        precondition(text.contains("Distributed systems") || text.contains("Keep the failure boundary"))
        precondition(blocks.flatMap(\.items).filter { $0.text == "Measure the whole request, not only the server." }.count == 1)

        let articleURL = source.deletingLastPathComponent().appendingPathComponent("v2/distsys.html")
        let direct = try await HTMLImporter.plan(at: articleURL)
        precondition(direct.collectionTitle == nil)
        precondition(direct.volumes.count == 1)
        precondition(direct.volumes[0].book.title == "Scalable Web Architecture and Distributed Systems")
        precondition(direct.volumes[0].book.chapters.count == 1)

        do {
            _ = try await HTMLImporter.plan(at: URL(string: "mailto:reader@example.com")!)
            preconditionFailure("unsupported URL unexpectedly imported")
        } catch let error as HTMLImportError {
            guard case .unsupportedURL = error else { throw error }
        }
        try verifyNestedPersistence(plan)
        print("HTML fixture parsed: \(plan.volumes.count) AOSA volumes")
    }

    @MainActor
    private static func verifyNestedPersistence(_ plan: HTMLImportPlan) throws {
        let schema = Schema([
            Book.self, LibraryCollection.self, Chapter.self, BookSection.self,
            ReadingPosition.self, DiscussionThread.self, ThreadMessage.self,
            Note.self, RetentionResult.self, RetentionDraft.self,
            QuizAttempt.self,
        ])
        let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
        let container = try ModelContainer(for: schema, configurations: [configuration])
        let context = ModelContext(container)
        let swe = LibraryCollection(title: "SWE")
        context.insert(swe)

        let books = try StructuredBookPersistence.persist(
            plan, parentCollection: swe, into: context
        )
        let aosa = try unwrap(swe.childCollections.first)
        precondition(aosa.title == "AOSA")
        precondition(aosa.parent === swe)
        precondition(books.count == 2)
        precondition(books.allSatisfy { $0.collection === aosa })

        do {
            _ = try StructuredBookPersistence.persist(
                plan, parentCollection: swe, into: context
            )
            preconditionFailure("duplicate AOSA volume import unexpectedly succeeded")
        } catch let error as HTMLImportError {
            guard case .alreadyImported = error else { throw error }
        }
    }

    private static func unwrap<T>(_ value: T?) throws -> T {
        guard let value else { throw ProbeError.missingFixtureValue }
        return value
    }

    private enum ProbeError: Error { case missingFixtureValue }
}
