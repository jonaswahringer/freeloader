import SwiftUI
import SwiftData

/// App root. The library screen itself lives in `Library/LibraryView.swift`
/// (ticket 24) — this stays a shell so `FreeloaderApp` has one stable entry
/// point regardless of what the first screen becomes.
struct ContentView: View {
    var body: some View {
        LibraryView()
    }
}

#Preview {
    ContentView()
        .modelContainer(for: Book.self, inMemory: true)
}
