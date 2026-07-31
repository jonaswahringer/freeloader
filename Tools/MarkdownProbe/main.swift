import Foundation

/// Build this with the Freeloader sources (or copy it into a debug target) to
/// inspect the deterministic Markdown fixture without creating a SwiftData
/// store. It deliberately asserts the source-to-StructuredBook contract,
/// rather than a UI appearance.
@main
struct MarkdownProbe {
    static func main() throws {
        let argument = CommandLine.arguments.dropFirst().first
            ?? "Tools/MarkdownFixtures/DeclarativeBook"
        let book = try MarkdownImporter.structure(
            at: URL(fileURLWithPath: argument, relativeTo: URL(fileURLWithPath: FileManager.default.currentDirectoryPath))
        )
        precondition(book.title == "A Declared Book")
        precondition(book.author == "Ada Markdown")
        precondition(book.chapters.map(\.title) == ["A Declared Book", "Origins", "Practice"])
        let origins = try! XCTUnwrap(book.chapters.dropFirst().first)
        let blocks = origins.sections.flatMap(\.blocks)
        let storedText = blocks.flatMap(\.items).map(\.text).joined(separator: " ")
        precondition(storedText.contains("Markdown arrives with author bold and a link"))
        precondition(!storedText.contains("https://example.com"))
        precondition(!storedText.contains("**author bold**"))
        precondition(blocks.contains { $0.kind == .quote })
        precondition(blocks.contains { $0.kind == .bulletList })
        precondition(blocks.contains { $0.kind == .numberedList })
        precondition(blocks.contains { $0.kind == .code })
        precondition(blocks.contains { $0.kind == .caption })
        precondition(blocks.contains { $0.kind == .table })
        print("Markdown fixture parsed: \(book.chapters.count) chapters")
    }

    /// A local optional unwrap keeps the probe dependency-free (and available
    /// outside XCTest) while still making fixture drift fail loudly.
    private static func XCTUnwrap<T>(_ value: T?) throws -> T {
        guard let value else { throw ProbeError.missingOrigins }
        return value
    }

    private enum ProbeError: Error { case missingOrigins }
}
