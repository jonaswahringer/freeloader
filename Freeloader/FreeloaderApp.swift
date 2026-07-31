import SwiftUI
import SwiftData

@main
struct FreeloaderApp: App {
    /// The store, and whether opening it on disk actually worked.
    ///
    /// This used to be a `fatalError`. On a schema the app is still growing —
    /// nine entity types and counting — the realistic way that fires is a
    /// migration mismatch after an update, and the shape it takes for the
    /// reader is the worst one available: the icon bounces, no window appears,
    /// no message is printed anywhere they can see, and nothing they can do
    /// changes it. Falling back to an in-memory store keeps the app openable
    /// and lets `LibraryView` say what happened and where the file is, which
    /// is the difference between a bad update and a lost library.
    struct Store {
        let container: ModelContainer
        let failure: String?
    }

    let store: Store = {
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
            QuizAttempt.self,
        ])
        let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: false)
        do {
            return Store(container: try ModelContainer(for: schema, configurations: [configuration]),
                         failure: nil)
        } catch {
            // Second try, in memory. If even this fails the schema itself is
            // malformed — a programmer error, not something a reader can be
            // handed a recovery path for.
            let fallback = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
            guard let memory = try? ModelContainer(for: schema, configurations: [fallback]) else {
                fatalError("Could not create an in-memory ModelContainer: \(error)")
            }
            return Store(container: memory, failure: error.localizedDescription)
        }
    }()

    var body: some Scene {
        WindowGroup {
            ContentView(storeFailure: store.failure)
        }
        .modelContainer(store.container)
        // A reading column wants room. Without a declared size the first
        // launch inherits whatever SwiftUI's content-driven default happens to
        // be — which on this layout was a 900×450 sliver, narrow enough that
        // the measure clamps and the bottom bar crowds the last line of prose.
        // Declaring a minimum also opts the window into frame restoration.
        .defaultSize(width: 980, height: 800)
        .commands { FreeloaderCommands() }
    }
}
