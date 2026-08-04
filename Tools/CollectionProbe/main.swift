import Foundation
import SwiftData

@main
enum CollectionProbe {
    @MainActor
    static func main() throws {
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

        let swe = LibraryCollection(title: "SWE")
        let aosa = LibraryCollection(title: "AOSA")
        let pragmatic = Book(title: "The Pragmatic Programmer")
        context.insert(swe)
        context.insert(aosa)
        context.insert(pragmatic)

        try swe.add(aosa)
        swe.add(pragmatic)
        try context.save()

        precondition(aosa.parent === swe)
        precondition(pragmatic.collection === swe)
        precondition(!swe.canMove(to: aosa), "A collection must not move below a descendant")
        do {
            try swe.move(to: aosa)
            preconditionFailure("Cycle-producing move unexpectedly succeeded")
        } catch CollectionMoveError.cycle {
            // Expected.
        }

        try aosa.move(to: nil)
        pragmatic.move(to: nil)
        try context.save()
        precondition(aosa.parent == nil)
        precondition(pragmatic.collection == nil)

        print("Collection composite verified: nested collections, book leaves, root moves, cycle rejection")
    }
}
