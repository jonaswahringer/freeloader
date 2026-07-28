import Foundation
import SwiftData

enum PDFImporter {
    /// Extract + structure off the main actor, then populate SwiftData models.
    ///
    /// Ticket 27 broke the single opaque `Task.detached` into named stages and
    /// gave it a `report` hook. The phases were always distinct — they just had
    /// no way to say so, which is why import could only ever be a spinner with
    /// no idea how far along it was. `report` is called from a background
    /// thread; `BookPreparer` is responsible for hopping to the main actor.
    @MainActor
    static func importPDF(
        at url: URL,
        into context: ModelContext,
        report: @escaping @Sendable (PreparationStage) -> Void = { _ in }
    ) async throws -> Book {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }

        let fallbackTitle = url.deletingPathExtension().lastPathComponent
        let imported = try await extractOffMain(url: url, fallbackTitle: fallbackTitle, report: report)
        let structured = imported.0

        try Task.checkCancellation()
        report(.saving)

        let book = Book(
            title: structured.title,
            author: structured.author,
            sourceFileName: url.lastPathComponent,
            coverImageData: imported.1
        )
        context.insert(book)
        for (ci, ch) in structured.chapters.enumerated() {
            let chapter = Chapter(index: ci, title: ch.title)
            chapter.sections = ch.sections.enumerated().map { si, s in
                BookSection(index: si, title: s.title, blocks: s.blocks)
            }
            book.chapters.append(chapter)
        }
        book.readingPosition = ReadingPosition(
            chapterIndex: firstContentChapterIndex(structured)
        )
        try context.save()
        return book
    }

    /// The heavy half, off the main actor but still *inside* the caller's task.
    ///
    /// This was a `Task.detached`, which is why the Cancel button on a
    /// preparation card could only ever be half-honest: a detached task is by
    /// definition unstructured, so it does not inherit cancellation, and every
    /// `Task.checkCancellation()` below was unreachable no matter what the
    /// reader pressed. The card would vanish and a 500-page extraction would
    /// keep running on its own thread to no one's benefit.
    ///
    /// A `nonisolated` async function gets the same thing detachment was being
    /// used for — it does not inherit the main actor, so `PDFExtraction`'s
    /// blocking work runs on the cooperative pool — while remaining a child of
    /// the caller, so cancellation propagates and the checkpoints fire.
    private nonisolated static func extractOffMain(
        url: URL,
        fallbackTitle: String,
        report: @escaping @Sendable (PreparationStage) -> Void
    ) async throws -> (StructuredBook, Data?) {
        report(.reading)
        let doc = try PDFExtraction.extract(url: url)
        try Task.checkCancellation()

        report(.structuring)
        let structured = PDFExtraction.structure(doc, fallbackTitle: fallbackTitle)
        try Task.checkCancellation()

        report(.cover)
        // Ticket 24: the only moment the source PDF is reachable — the
        // security scope closes when the caller returns and only the file's
        // *name* is stored. Nil is the ordinary outcome (page 1 isn't a
        // designed cover); the shelf draws a subject cover then.
        return (structured, CoverExtraction.coverPNG(url: url))
    }

    /// Skip a leading "Front Matter" chapter when opening a fresh book.
    private static func firstContentChapterIndex(_ book: StructuredBook) -> Int {
        if book.chapters.count > 1, book.chapters[0].title == "Front Matter" { return 1 }
        return 0
    }
}
