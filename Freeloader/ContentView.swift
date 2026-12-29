import SwiftUI
import SwiftData

/// App root. The library screen itself lives in `Library/LibraryView.swift`
/// (ticket 24) — this stays a shell so `FreeloaderApp` has one stable entry
/// point regardless of what the first screen becomes.
struct ContentView: View {
    /// Non-nil when the on-disk store refused to open and the app is running
    /// on a temporary in-memory one. Surfaced here rather than inside
    /// `LibraryView` because it is a fact about the *app*, not the shelf, and
    /// it has to stay visible when the shelf is empty — which, in this state,
    /// it always is.
    var storeFailure: String? = nil

    @State private var showStoreDetail = false

    var body: some View {
        VStack(spacing: 0) {
            if let storeFailure {
                storeBanner(storeFailure)
            }
            LibraryView()
        }
        // Below this the hero card's cover and text collide and the header's
        // title and Import button crush together. A declared minimum is also
        // what lets macOS restore the window frame between launches.
        .frame(minWidth: 640, minHeight: 480)
    }

    private func storeBanner(_ detail: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: "exclamationmark.triangle.fill")
                Text("Your library couldn’t be opened, so this session is temporary.")
                    .fontWeight(.medium)
                Spacer()
                Button(showStoreDetail ? "Hide Details" : "Details") {
                    withAnimation(.easeOut(duration: 0.15)) { showStoreDetail.toggle() }
                }
                .buttonStyle(.borderless)
                #if os(macOS)
                Button("Reveal in Finder") { revealStore() }
                    .buttonStyle(.link)
                #endif
            }
            Text("Books you import now won’t be saved. Your existing books are still on disk — nothing has been deleted.")
                .font(.callout)
                .foregroundStyle(.secondary)
            if showStoreDetail {
                Text(detail)
                    .font(.system(.caption, design: .monospaced))
                    .textSelection(.enabled)
                    .foregroundStyle(.secondary)
            }
        }
        .font(.system(size: 12.5))
        .padding(.horizontal, 20)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.yellow.opacity(0.14))
        .overlay(alignment: .bottom) { Divider() }
    }

    #if os(macOS)
    private func revealStore() {
        let support = URL.applicationSupportDirectory.appending(path: "default.store")
        NSWorkspace.shared.activateFileViewerSelecting([support])
    }
    #endif
}

#Preview {
    ContentView()
        .modelContainer(for: Book.self, inMemory: true)
}

#Preview("Store failed") {
    ContentView(storeFailure: "The model configuration used to open the store is incompatible with the one that was used to create the store.")
        .modelContainer(for: Book.self, inMemory: true)
}
