import SwiftUI
import SwiftData
import UniformTypeIdentifiers

// Ticket 24 — the shelf.
//
// 0.5s: a cool slate field with ONE warm book card glowing near the top.
//
// Who: someone who opens Freeloader several times a week and, nine times out
// of ten, wants to get back into the book they are already inside. Choosing a
// *different* book is the rare case; importing is rarer still.
// Feel: calm, and pulled in. Not a dashboard, not a celebration — a quiet room
// where one book is already open on the table.
// So: the primary action IS the design. The book in progress gets a card with
// its cover, its place, and a single tap that resumes; everything else is a
// quiet column underneath. The field is cool (`LibraryPalette`) precisely so
// the warm covers are the only bright things on screen — the eye finds the
// book with no reading required.
//
// Progress is chapter-granular everywhere. Word-accurate progress would mean
// flattening every section's blocks (`BookSection.text` is computed, not
// stored) for every book on screen, i.e. a full-library string join on the
// shelf's render path — and a percentage derived from a chapter index is fake
// precision. "Chapter 4 of 11" is the cheap answer and the honest one.

struct LibraryView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.colorScheme) private var scheme
    @Query(sort: \Book.addedAt, order: .reverse) private var books: [Book]

    @State private var showImporter = false
    @State private var importingName: String?
    @State private var importError: String?
    @State private var pendingDeletion: Book?
    @State private var hovered: PersistentIdentifier?
    /// Navigation is driven explicitly rather than by `NavigationLink`, and
    /// that is load-bearing: a link inside a `List` opts its row into AppKit's
    /// table selection, which paints a full-bleed system-blue bar straight
    /// through the hero card's rounded corners and ignores every background
    /// modifier on the row. A plain `Button` appending to this path navigates
    /// identically with no table chrome, leaving the shelf free to show its own
    /// hover feedback.
    @State private var path = NavigationPath()

    /// Carries "the reader already answered *continue?* on the shelf" into the
    /// reading view, so the hero's Continue doesn't hand them ticket 16's
    /// resume prompt two seconds later asking the same question.
    private struct OpenBook: Hashable {
        let book: Book
        let resumeAnswered: Bool
    }

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if books.isEmpty && importingName == nil {
                    emptyShelf
                } else {
                    shelf
                }
            }
            .background(LibraryPalette.shelfGradient(scheme).ignoresSafeArea())
            .navigationTitle("Freeloader")
            #if !os(macOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .navigationDestination(for: OpenBook.self) { open in
                ReadingView(book: open.book, resumeAnswered: open.resumeAnswered)
            }
            .fileImporter(isPresented: $showImporter, allowedContentTypes: [.pdf]) { result in
                guard case .success(let url) = result else { return }
                importBook(at: url)
            }
            .task(id: books.count) {
                // Retroactive pass: build wikis for books imported before this
                // feature existed (or left incomplete by a quit mid-generation).
                WikiGenerator.shared.scan(books: books)
                classifySubjects()
                // Ticket 27: the build/layout caches are empty at launch, so
                // the one book the reader is overwhelmingly likely to open
                // would otherwise pay the full cold cost. Warming it while
                // they look at the shelf is the relaunch half of "prepare
                // before the reading view opens" — and it needs no persisted
                // cache, only the head start.
                if let hero { BookPreparer.shared.warmHero(hero) }
            }
            .onChange(of: wikiTick) {
                // A book's notes just grew — that may be the first moment
                // `SubjectClassifier` has anything worth reading.
                classifySubjects()
            }
            .alert("Import Failed", isPresented: .init(
                get: { importError != nil },
                set: { if !$0 { importError = nil } }
            )) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(importError ?? "")
            }
            .confirmationDialog(
                pendingDeletion.map { "Delete “\($0.title)”?" } ?? "Delete Book?",
                isPresented: .init(
                    get: { pendingDeletion != nil },
                    set: { if !$0 { pendingDeletion = nil } }
                ),
                presenting: pendingDeletion
            ) { book in
                Button("Delete Book", role: .destructive) { delete(book) }
                Button("Cancel", role: .cancel) {}
            } message: { book in
                Text("This removes the book and everything anchored to it — \(book.chapters.count) chapters, your notes, discussions, and check-in results, plus its generated book notes. This can’t be undone.")
            }
        }
    }

    // MARK: Shelf

    // A List rather than the LazyVStack this layout would otherwise want:
    // swipe-to-delete on iPad rides on it, and losing that would be a
    // regression. The stock chrome is turned all the way down instead.
    private var shelf: some View {
        List {
            header
                .listRowInsets(EdgeInsets(top: 18, leading: 20, bottom: 10, trailing: 20))
                .plainShelfRow()

            if let name = importingName {
                importingCard(name)
                    .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 12, trailing: 20))
                    .plainShelfRow()
            }

            if let hero {
                heroCard(hero)
                    .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 8, trailing: 20))
                    .plainShelfRow()
            }

            if !rest.isEmpty {
                Section {
                    ForEach(rest) { book in
                        bookRow(book)
                            // 10 less on each side than the hero: the row's own
                            // hover fill supplies the rest, so both still line
                            // up at 20/14 from the window edge.
                            .listRowInsets(EdgeInsets(top: 2, leading: 10, bottom: 2, trailing: 4))
                            .plainShelfRow()
                    }
                    .onDelete { offsets in
                        // iPad swipe funnels into the same confirmation step.
                        if let i = offsets.first { pendingDeletion = rest[i] }
                    }
                } header: {
                    Text("ON THE SHELF")
                        .font(.system(size: 10, weight: .semibold))
                        .tracking(1.5)
                        .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                        .padding(.top, 14)
                        .padding(.leading, 20)
                        .listRowInsets(EdgeInsets())
                        .plainShelfRow()
                }
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        // Not 0 — AppKit's table rejects a zero row height outright
        // ("Negative values for setRowHeight: not allowed"), which is what a
        // literal reading of "let the cards size themselves" produced first.
        .environment(\.defaultMinListRowHeight, 1)
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            Text("YOUR LIBRARY")
                .font(.system(size: 10.5, weight: .semibold))
                .tracking(1.8)
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
            Spacer()
            Button {
                showImporter = true
            } label: {
                Label("Import PDF", systemImage: "plus")
                    .font(.system(size: 12, weight: .medium))
            }
            .buttonStyle(.bordered)
            .tint(LibraryPalette.accent(scheme))
            .disabled(importingName != nil)
        }
    }

    // MARK: Hero — the book you're inside

    private func heroCard(_ book: Book) -> some View {
        HStack(alignment: .top, spacing: 0) {
            Button {
                open(book, resumeAnswered: true)
            } label: {
                HStack(alignment: .top, spacing: 18) {
                    BookCoverView(book: book, height: 132)
                    VStack(alignment: .leading, spacing: 5) {
                        Text(hasStarted(book) ? "CONTINUE READING" : "START READING")
                            .font(.system(size: 10, weight: .semibold))
                            .tracking(1.5)
                            .foregroundStyle(LibraryPalette.accent(scheme))
                        Text(book.title)
                            .font(.system(.title2, design: .serif).weight(.medium))
                            .foregroundStyle(LibraryPalette.ink(scheme))
                            .lineLimit(2)
                            .fixedSize(horizontal: false, vertical: true)
                        if let author = book.author {
                            Text(author)
                                .font(.system(size: 12.5))
                                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                                .lineLimit(1)
                        }
                        Spacer(minLength: 12)
                        progressBlock(book)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(18)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .background {
            ZStack {
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .fill(LibraryPalette.card(scheme))
                // The warmth of the page, leaking out from behind the cover.
                Circle()
                    .fill(LibraryPalette.accent(scheme).opacity(scheme == .dark ? 0.16 : 0.10))
                    .frame(width: 190, height: 190)
                    .blur(radius: 55)
                    .offset(x: -70)
                    .allowsHitTesting(false)
            }
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            // The shelf's own "you're pointing at this" — the card's edge warms
            // instead of a blue bar landing on top of it.
            .overlay {
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .strokeBorder(
                        isHovered(book)
                            ? LibraryPalette.accent(scheme).opacity(0.45)
                            : LibraryPalette.hairline(scheme),
                        lineWidth: 1
                    )
            }
            .animation(.easeOut(duration: 0.15), value: hovered)
            .shadow(color: .black.opacity(scheme == .dark ? 0.35 : 0.08), radius: 16, y: 6)
        }
        // Sibling of the link, never nested inside it, so the two hit areas
        // can't be mistaken for each other (same rule as the row).
        .overlay(alignment: .topTrailing) {
            deleteAffordance(for: book).padding(8)
        }
        .contextMenu {
            Button("Delete Book…", role: .destructive) { pendingDeletion = book }
        }
        .onHover { inside in track(hover: inside, on: book) }
    }

    // MARK: Rows

    private func bookRow(_ book: Book) -> some View {
        HStack(spacing: 8) {
            Button {
                open(book, resumeAnswered: false)
            } label: {
                HStack(spacing: 14) {
                    BookCoverView(book: book, height: 56)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(book.title)
                            .font(.system(.callout, design: .serif).weight(.medium))
                            .foregroundStyle(LibraryPalette.ink(scheme))
                            .lineLimit(1)
                        Text(rowSubtitle(book))
                            .font(.system(size: 11.5))
                            .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                            .lineLimit(1)
                        if hasStarted(book) {
                            progressBar(fraction: progressFraction(book))
                                .frame(maxWidth: 160)
                                .padding(.top, 2)
                        }
                    }
                    Spacer(minLength: 8)
                }
                .padding(.vertical, 8)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            wikiIndicator(for: book)
            deleteAffordance(for: book)
        }
        .padding(.horizontal, 10)
        .background {
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(LibraryPalette.card(scheme).opacity(isHovered(book) ? 0.7 : 0))
        }
        .animation(.easeOut(duration: 0.15), value: hovered)
        .contextMenu {
            Button("Delete Book…", role: .destructive) { pendingDeletion = book }
        }
        .onHover { inside in track(hover: inside, on: book) }
    }

    private func rowSubtitle(_ book: Book) -> String {
        var parts: [String] = []
        if let author = book.author { parts.append(author) }
        parts.append(progressLabel(book))
        if hasStarted(book), let updated = book.readingPosition?.updatedAt {
            parts.append(updated.formatted(.relative(presentation: .named)))
        }
        return parts.joined(separator: " · ")
    }

    // MARK: Progress

    private func progressBlock(_ book: Book) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(progressLabel(book))
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
            progressBar(fraction: progressFraction(book))
        }
    }

    private func progressBar(fraction: Double) -> some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(LibraryPalette.hairline(scheme))
                Capsule()
                    .fill(LibraryPalette.accent(scheme))
                    .frame(width: max(proxy.size.width * fraction, fraction > 0 ? 3 : 0))
            }
        }
        .frame(height: 2.5)
    }

    /// The importer seeds a position at the first content chapter (0 or 1) with
    /// word 0, so "started" means past that seed — not merely "has a position".
    private func hasStarted(_ book: Book) -> Bool {
        guard let pos = book.readingPosition else { return false }
        return pos.wordIndex > 0 || pos.chapterIndex > 1
    }

    private func progressLabel(_ book: Book) -> String {
        let total = book.chapters.count
        guard hasStarted(book), let pos = book.readingPosition, total > 0 else {
            return total > 0 ? "\(total) chapters · not started" : "No chapters"
        }
        return "Chapter \(min(pos.chapterIndex + 1, total)) of \(total)"
    }

    private func progressFraction(_ book: Book) -> Double {
        let total = book.chapters.count
        guard total > 0, hasStarted(book), let pos = book.readingPosition else { return 0 }
        return min(max(Double(pos.chapterIndex) / Double(total), 0), 1)
    }

    // MARK: Ordering

    /// Most recently *read* book, or the newest import when nothing has been
    /// opened yet — either way, the one the reader most likely came for.
    private var hero: Book? {
        books.filter(hasStarted).max { lastActivity($0) < lastActivity($1) } ?? books.first
    }

    private var rest: [Book] {
        guard let hero else { return [] }
        return books
            .filter { $0.persistentModelID != hero.persistentModelID }
            .sorted { lastActivity($0) > lastActivity($1) }
    }

    private func lastActivity(_ book: Book) -> Date {
        hasStarted(book) ? (book.readingPosition?.updatedAt ?? book.addedAt) : book.addedAt
    }

    // MARK: Wiki + delete affordances

    /// Unobtrusive wiki-generation status: a small amber ring that fills as
    /// chapters finish, then simply disappears. Failures whisper, not shout.
    @ViewBuilder
    private func wikiIndicator(for book: Book) -> some View {
        if let progress = WikiGenerator.shared.progress(for: book) {
            switch progress.phase {
            case .generating:
                ZStack {
                    Circle().stroke(LibraryPalette.hairline(scheme), lineWidth: 2)
                    Circle()
                        .trim(from: 0, to: max(progress.fraction, 0.04))
                        .stroke(
                            LibraryPalette.accent(scheme),
                            style: StrokeStyle(lineWidth: 2, lineCap: .round)
                        )
                        .rotationEffect(.degrees(-90))
                }
                .frame(width: 13, height: 13)
                .animation(.smooth(duration: 0.4), value: progress.completed)
                .help("Preparing book notes — \(progress.completed) of \(progress.total) chapters")
                .accessibilityLabel("Preparing book notes, \(progress.completed) of \(progress.total) chapters")
            case .failed(let reason):
                Image(systemName: "exclamationmark.circle")
                    .font(.system(size: 11))
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                    .help("Book notes incomplete: \(reason)")
            case .unavailable, .done:
                EmptyView() // quiet — reading works fine without notes
            }
        }
    }

    /// The walkthrough's open question — a trash can in every row is loud on a
    /// screen whose whole job is to be calm. Answer: reveal it on hover, where
    /// row actions live on macOS. iPad keeps swipe-to-delete, and both
    /// platforms keep the context menu, so no path is lost.
    @ViewBuilder
    private func deleteAffordance(for book: Book) -> some View {
        #if os(macOS)
        Button {
            pendingDeletion = book
        } label: {
            Image(systemName: "trash")
                .font(.system(size: 12))
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                .frame(width: 26, height: 26)
                .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .opacity(hovered == book.persistentModelID ? 1 : 0)
        .animation(.easeOut(duration: 0.12), value: hovered)
        .help("Delete “\(book.title)”")
        .accessibilityLabel("Delete \(book.title)")
        #endif
    }

    private func open(_ book: Book, resumeAnswered: Bool) {
        path.append(OpenBook(book: book, resumeAnswered: resumeAnswered))
    }

    private func isHovered(_ book: Book) -> Bool {
        hovered == book.persistentModelID
    }

    private func track(hover inside: Bool, on book: Book) {
        let id = book.persistentModelID
        if inside {
            hovered = id
        } else if hovered == id {
            hovered = nil
        }
    }

    // MARK: Importing

    private func importingCard(_ name: String) -> some View {
        HStack(spacing: 14) {
            RoundedRectangle(cornerRadius: 4, style: .continuous)
                .fill(LibraryPalette.hairline(scheme))
                .frame(width: BookCoverView.aspect * 56, height: 56)
            VStack(alignment: .leading, spacing: 5) {
                Text(name)
                    .font(.system(.callout, design: .serif).weight(.medium))
                    .foregroundStyle(LibraryPalette.ink(scheme))
                    .lineLimit(1)
                Text("Reading the PDF and finding its chapters…")
                    .font(.system(size: 11.5))
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                ProgressView()
                    .progressViewStyle(.linear)
                    .tint(LibraryPalette.accent(scheme))
                    .frame(maxWidth: 200)
            }
            Spacer(minLength: 0)
        }
        .padding(14)
        .background {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(LibraryPalette.card(scheme).opacity(0.6))
        }
    }

    // MARK: Empty

    private var emptyShelf: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            // A skeleton of the shelf it's about to become, rather than a
            // shrug with an icon on it.
            HStack(spacing: 12) {
                ForEach(0..<3, id: \.self) { slot in
                    RoundedRectangle(cornerRadius: 5, style: .continuous)
                        .strokeBorder(
                            LibraryPalette.hairline(scheme),
                            style: StrokeStyle(lineWidth: 1.5, dash: [5, 5])
                        )
                        .frame(width: 52, height: 78)
                        .rotationEffect(.degrees(slot == 2 ? 6 : 0))
                        .opacity(1 - Double(slot) * 0.22)
                }
            }
            .padding(.bottom, 28)

            Text("Nothing on the shelf yet")
                .font(.system(.title3, design: .serif).weight(.medium))
                .foregroundStyle(LibraryPalette.ink(scheme))
            Text("Import a PDF and Freeloader paces it word by word,\nexplains what you highlight, and checks what stuck.")
                .font(.system(size: 12.5))
                .multilineTextAlignment(.center)
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                .padding(.top, 8)

            Button {
                showImporter = true
            } label: {
                Label("Import a PDF", systemImage: "plus")
                    .font(.system(size: 13, weight: .medium))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
            }
            .buttonStyle(.borderedProminent)
            .tint(LibraryPalette.accent(scheme))
            .padding(.top, 22)

            Text("Text-based PDFs only — scanned books aren’t supported yet.")
                .font(.system(size: 10.5))
                .foregroundStyle(LibraryPalette.inkQuiet(scheme).opacity(0.8))
                .padding(.top, 14)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(32)
    }

    // MARK: Actions

    /// A cheap signal that some book's notes just grew — `WikiGenerator` is
    /// `@Observable`, so reading it here is enough to re-fire classification
    /// when a wiki finally has something worth reading.
    private var wikiTick: Int {
        WikiGenerator.shared.progress.values.reduce(0) { $0 + $1.completed }
    }

    private func classifySubjects() {
        for book in books { SubjectClassifier.shared.ensureSubject(for: book) }
    }

    private func delete(_ book: Book) {
        // Stop any in-flight preparation before the models go away.
        BookPreparer.shared.cancel(bookID: book.persistentModelID)
        if let wikiID = book.wikiID { BookWiki.remove(wikiID: wikiID) }
        CoverImageCache.shared.forget(book)
        context.delete(book)
        pendingDeletion = nil
    }

    private func importBook(at url: URL) {
        importingName = url.deletingPathExtension().lastPathComponent
        Task {
            defer { importingName = nil }
            // Ticket 27: `importAndPrepare` returns once the book is persisted
            // and keeps typesetting chapter 1 in the background, so wiki
            // generation — a separate, minutes-long, non-blocking lane — is
            // kicked off here rather than waiting behind the readiness bar.
            switch await BookPreparer.shared.importAndPrepare(url: url, into: context) {
            case .success(let book):
                WikiGenerator.shared.ensureWiki(for: book)
                SubjectClassifier.shared.ensureSubject(for: book)
            case .failure(is CancellationError):
                break
            case .failure(let error):
                importError = error.localizedDescription
            }
        }
    }
}

private extension View {
    /// Strips a List row back to a bare canvas so the shelf's own cards are
    /// the only chrome on screen.
    func plainShelfRow() -> some View {
        listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
    }
}

#Preview {
    LibraryView()
        .modelContainer(for: Book.self, inMemory: true)
}
