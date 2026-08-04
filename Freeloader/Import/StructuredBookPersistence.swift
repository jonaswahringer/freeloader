import Foundation
import SwiftData

/// The one source-neutral boundary between importers and the stored reading
/// model. Importers produce `StructuredBook`; everything after this point is
/// deliberately unaware whether the source was a PDF, a Markdown file, or a
/// fetched folder that ticket 51 has placed on disk.
enum StructuredBookPersistence {
    @MainActor
    static func persist(
        _ structured: StructuredBook,
        sourceFileName: String,
        coverImageData: Data? = nil,
        structureIsDeclared: Bool = false,
        isPreview: Bool = false,
        into context: ModelContext
    ) throws -> Book {
        let book = Book(
            title: structured.title,
            author: structured.author,
            sourceFileName: sourceFileName,
            coverImageData: coverImageData
        )
        // Set BEFORE the insert, not corrected after the save. The shelf's
        // `@Query` refreshes off the save notification, so a book that is
        // briefly un-flagged is a book that briefly appears on the shelf and
        // then vanishes — a flash the reader has no way to read as anything but
        // a glitch.
        book.isPreview = isPreview
        // Markdown arrives with the hierarchy it declares. `structureRefinedAt`
        // is the existing "do not repair this book" gate, so using it here
        // avoids a source-format flag that every downstream consumer would
        // otherwise need to understand.
        if structureIsDeclared { book.structureRefinedAt = .now }
        context.insert(book)
        for (chapterIndex, structuredChapter) in structured.chapters.enumerated() {
            let chapter = Chapter(index: chapterIndex, title: structuredChapter.title)
            chapter.sections = structuredChapter.sections.enumerated().map { sectionIndex, section in
                BookSection(index: sectionIndex, title: section.title, blocks: section.blocks)
            }
            book.chapters.append(chapter)
        }
        book.readingPosition = ReadingPosition(
            chapterIndex: firstContentChapterIndex(structured)
        )
        try context.save()
        return book
    }

    /// Materialises a site plan atomically: one normal reading book per
    /// volume, grouped under the plan's collection when it has one. The model
    /// deliberately owns collection membership, so importers never mutate a
    /// relationship array directly.
    @MainActor
    static func persist(
        _ plan: HTMLImportPlan,
        parentCollection: LibraryCollection? = nil,
        isPreview: Bool = false,
        into context: ModelContext
    ) throws -> [Book] {
        let collections = try context.fetch(FetchDescriptor<LibraryCollection>())
        let collection: LibraryCollection?
        if let title = plan.collectionTitle {
            collection = collections.first {
                $0.title == title && $0.parent === parentCollection
            }
        } else {
            collection = parentCollection
        }

        let existing = try context.fetch(FetchDescriptor<Book>())
        // A named plan with no matching collection is about to create a fresh
        // destination, so an unrelated root book with the same title is not a
        // duplicate. Direct-article imports, including root imports, still
        // compare inside their actual destination.
        let duplicate: HTMLImportedVolume?
        if isPreview {
            duplicate = nil
        } else if plan.collectionTitle != nil, collection == nil {
            duplicate = nil
        } else {
            duplicate = plan.volumes.first { volume in
                existing.contains { book in
                    book.title == volume.book.title && book.collection === collection
                }
            }
        }
        if let duplicate { throw HTMLImportError.alreadyImported(duplicate.title) }

        let destination: LibraryCollection?
        if let collection {
            destination = collection
        } else if let title = plan.collectionTitle {
            let newCollection = LibraryCollection(title: title, parent: parentCollection)
            context.insert(newCollection)
            destination = newCollection
        } else {
            destination = parentCollection
        }

        var books: [Book] = []
        for volume in plan.volumes {
            let book = materialise(
                volume.book,
                sourceFileName: volume.sourceURL.absoluteString,
                coverImageData: nil,
                structureIsDeclared: true,
                isPreview: isPreview
            )
            context.insert(book)
            if let destination { destination.add(book) }
            books.append(book)
        }
        try context.save()
        return books
    }

    private static func materialise(
        _ structured: StructuredBook,
        sourceFileName: String,
        coverImageData: Data?,
        structureIsDeclared: Bool,
        isPreview: Bool = false
    ) -> Book {
        let book = Book(
            title: structured.title,
            author: structured.author,
            sourceFileName: sourceFileName,
            coverImageData: coverImageData
        )
        book.isPreview = isPreview
        if structureIsDeclared { book.structureRefinedAt = .now }
        for (chapterIndex, structuredChapter) in structured.chapters.enumerated() {
            let chapter = Chapter(index: chapterIndex, title: structuredChapter.title)
            chapter.sections = structuredChapter.sections.enumerated().map { sectionIndex, section in
                BookSection(index: sectionIndex, title: section.title, blocks: section.blocks)
            }
            book.chapters.append(chapter)
        }
        book.readingPosition = ReadingPosition(chapterIndex: firstContentChapterIndex(structured))
        return book
    }

    /// PDF imports sometimes carry a leading unnumbered front-matter chapter.
    /// Keep the opening rule at the persistence boundary so every source gets
    /// the same stored reading-position convention.
    private static func firstContentChapterIndex(_ book: StructuredBook) -> Int {
        if book.chapters.count > 1, book.chapters[0].title == "Front Matter" { return 1 }
        return 0
    }
}
