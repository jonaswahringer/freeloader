import SwiftUI
import SwiftData
import UniformTypeIdentifiers
#if os(macOS)
import AppKit
#endif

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
    private static let markdownContentType = UTType(filenameExtension: "md") ?? .plainText

    @Environment(\.modelContext) private var context
    @Environment(\.colorScheme) private var scheme
    #if os(macOS)
    /// The window this shelf is hosted in, so a claimed file can be raised
    /// along with the reader it opens. Nil until one runloop turn after appear.
    @State private var hostWindow: NSWindow?
    #endif
    /// Previews are excluded at the query, which is the only place that holds.
    /// `books` feeds the hero, the shelf rows, the root scope AND the retroactive
    /// wiki/subject/structure scans in `.task(id: books.count)` — filtering
    /// downstream would mean remembering the rule in five places and spending
    /// minutes of Claude on a file the reader may close in thirty seconds.
    @Query(filter: #Predicate<Book> { !$0.isPreview },
           sort: \Book.addedAt, order: .reverse)
    private var books: [Book]
    @Query(sort: \LibraryCollection.createdAt) private var collections: [LibraryCollection]

    @State private var showImporter = false
    @State private var importError: String?
    @State private var pendingDeletion: Book?
    @State private var hovered: PersistentIdentifier?
    /// True while a drag is over the shelf and carrying something we'd accept.
    @State private var dropTargeted = false
    /// The book whose title is being edited, and the draft that will replace it.
    /// Held apart from the model so Escape can simply drop the draft.
    @State private var renaming: Book?
    @State private var renameDraft = ""
    @State private var creatingCollection = false
    @State private var collectionDraft = ""
    @State private var pendingCollectionDeletion: LibraryCollection?
    @State private var importingLink = false
    @State private var linkDraft = ""
    /// This is intentionally a local zoom state, not another NavigationStack
    /// destination. Reading already owns the stack; keeping the shelf's
    /// hierarchy inside its root makes a collection feel like opening a part of
    /// the same room, and keeps the import panel available at every depth.
    @State private var collectionTrail: [LibraryCollection] = []
    /// The transition direction is part of the interaction contract: entering
    /// a folder compresses and advances the shelf, while a breadcrumb retreat
    /// expands from the other side. `List` does not infer this from changed
    /// rows, so the view states it explicitly below.
    @State private var collectionZoomForward = true
    /// Navigation is driven explicitly rather than by `NavigationLink`, and
    /// that is load-bearing: a link inside a `List` opts its row into AppKit's
    /// table selection, which paints a full-bleed system-blue bar straight
    /// through the hero card's rounded corners and ignores every background
    /// modifier on the row. A plain `Button` appending to this path navigates
    /// identically with no table chrome, leaving the shelf free to show its own
    /// hover feedback.
    @State private var path = NavigationPath()

    /// Files handed over by Finder, waiting to be opened. See `FileOpenRequests`
    /// for why they arrive through a mailbox rather than a call.
    private let openRequests = FileOpenRequests.shared

    /// Carries "the reader already answered *continue?* on the shelf" into the
    /// reading view, so the hero's Continue doesn't hand them ticket 16's
    /// resume prompt two seconds later asking the same question.
    private struct OpenBook: Hashable {
        let book: Book
        let resumeAnswered: Bool
    }

    var body: some View {
        // Importing hangs out here, *outside* the NavigationStack, and that
        // placement is the whole point. Attached to the stack's root content it
        // rode along with the shelf: push a book and the root leaves the
        // hierarchy, taking the file panel and the published command with it —
        // so ⌘O greyed out for a reader who was already inside a book, which is
        // exactly the reader most likely to be adding the next one. Out here it
        // survives the push, and the panel presents from either screen.
        navigation
            // Multiple selection because the panel is where a reader arrives
            // holding a folder of books, and picking them one at a time means
            // reopening the panel once per book for no reason — `BookPreparer`
            // already runs concurrent preparations, and the shelf already
            // stacks a card per book, so nothing downstream needed teaching.
            .fileImporter(
                isPresented: $showImporter,
                allowedContentTypes: [.pdf, .folder, Self.markdownContentType],
                allowsMultipleSelection: true
            ) { result in
                switch result {
                case .success(let urls):
                    for url in urls { importBook(at: url) }
                case .failure(let error):
                    // This branch used to be discarded wholesale, which meant a
                    // panel that genuinely failed — an unreadable volume, a
                    // sandbox refusal — looked exactly like the reader pressing
                    // Cancel: nothing happened and nothing was said. A real
                    // failure is now the one thing the alert reports.
                    if (error as? CocoaError)?.code != .userCancelled {
                        importError = error.localizedDescription
                    }
                }
            }
            // Reserved for the file *panel* failing, which is the one import
            // problem that has no card to live on — there is no preparation
            // yet, so there is nothing on the shelf to degrade in place.
            // Failures during preparation deliberately do NOT come here; see
            // `importBook(at:)`.
            .alert("Import Failed", isPresented: .init(
                get: { importError != nil },
                set: { if !$0 { importError = nil } }
            )) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(importError ?? "")
            }
            // `focusedSceneValue`, not `focusedValue`: the shelf is a passive
            // surface and rarely holds key focus — a text field in the reading
            // view, or nothing at all, usually does — and a window-scoped value
            // would leave ⌘O greyed out for exactly the reader who has no book
            // open yet. Scene scope means "this window can import", which is
            // true whether or not the shelf is the first responder.
            .focusedSceneValue(
                \.libraryCommands,
                LibraryCommandActions(importBook: { showImporter = true })
            )
            // Out here with the file panel, and for the same reason: a Finder
            // open that lands while the reader is already inside a book has to
            // reach a live view, and the stack's root content is not reliably
            // one. This also has to run in BOTH shapes — the `.task` catches a
            // cold launch, where AppKit delivers the URL before this view has
            // ever appeared, and `onChange` catches every open after that.
            .task {
                PreviewSweep.runOnce(in: context)
                drainOpenRequests()
            }
            .onChange(of: openRequests.pending) { _, pending in
                guard !pending.isEmpty else { return }
                drainOpenRequests()
            }
            #if os(macOS)
            // Which window this shelf lives in, so the one that claims a file
            // can also come forward with it. See `HostWindowReader`.
            .background(HostWindowReader { window in
                if hostWindow !== window { hostWindow = window }
            })
            #endif
            // The Chrome extension hands over exactly one validated web URL.
            // This modifier stays outside the navigation root for the same
            // reason as Finder opens: it must work while a book is on screen.
            .onOpenURL(perform: openIncomingURL)
    }

    private var navigation: some View {
        NavigationStack(path: $path) {
            Group {
                if books.isEmpty && collections.isEmpty && BookPreparer.shared.active.isEmpty {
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
            .task(id: books.count) {
                // Retroactive pass: build wikis for books imported before this
                // feature existed (or left incomplete by a quit mid-generation).
                WikiGenerator.shared.scan(books: books)
                classifySubjects()
                // Ticket 32: same reason as the wiki scan, and more urgent —
                // the structure pass runs for ~10 minutes, so a quit lands
                // inside it far more often than not, and only this brings the
                // unfinished book back.
                StructureRefiner.shared.scan(books: books)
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
        // Hung on the NavigationStack rather than beside the two presentations
        // above it. Three presentation modifiers stacked on one view is where
        // SwiftUI starts dropping whichever it feels like; one level up costs
        // nothing and keeps each presentation on a view that owns only it.
        .alert("Rename Book", isPresented: .init(
            get: { renaming != nil },
            set: { if !$0 { renaming = nil } }
        )) {
            // An alert rather than a sheet: the whole interaction is one field
            // and two outcomes, and a sheet would charge a title bar, a
            // dismissal gesture and a scene change for that. Return fires the
            // default button and Escape the cancel role, so the keyboard
            // contract is the platform's own rather than something
            // re-implemented here.
            TextField("Title", text: $renameDraft)
            Button("Cancel", role: .cancel) { renaming = nil }
            Button("Save") { commitRename() }
                .keyboardShortcut(.defaultAction)
        } message: {
            Text("Titles are guessed from the PDF, and the guess is sometimes a running header or the filename. This one is yours.")
        }
        .alert(collectionPromptTitle, isPresented: $creatingCollection) {
            TextField("Collection name", text: $collectionDraft)
            Button("Cancel", role: .cancel) { collectionDraft = "" }
            Button("Create") { createCollection() }
                .keyboardShortcut(.defaultAction)
        } message: {
            Text(currentCollection == nil
                 ? "Collections keep related books together without changing how they read."
                 : "This collection will live inside \(currentCollection?.title ?? "this collection").")
        }
        .alert("Import from Link", isPresented: $importingLink) {
            TextField("https://example.com/book", text: $linkDraft)
            Button("Cancel", role: .cancel) { linkDraft = "" }
            Button("Import") { importLink() }
                .keyboardShortcut(.defaultAction)
        } message: {
            Text("Paste the index page for a static HTML book.")
        }
        .confirmationDialog(
            pendingCollectionDeletion.map { "Delete “\($0.title)”?" } ?? "Delete Collection?",
            isPresented: .init(
                get: { pendingCollectionDeletion != nil },
                set: { if !$0 { pendingCollectionDeletion = nil } }
            ),
            presenting: pendingCollectionDeletion
        ) { collection in
            Button("Delete Collection", role: .destructive) { delete(collection) }
            Button("Cancel", role: .cancel) {}
        } message: { collection in
            Text("Its direct books and collections will move to \(collection.parent?.title ?? "the library root"). Nothing you can read, annotate, or revisit will be deleted.")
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

            if !collectionTrail.isEmpty {
                collectionBreadcrumbs
                    .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 10, trailing: 20))
                    .plainShelfRow()
            }

            // Ticket 28: driven by BookPreparer's real staged signal, not by
            // a filename set and cleared around the import call. That matters
            // beyond tidiness — `importAndPrepare` returns at *persist*, so the
            // old card vanished while typesetting was still running, which is
            // precisely the stretch the reader is waiting through.
            ForEach(BookPreparer.shared.active) { preparation in
                PreparationCard(preparation: preparation) {
                    BookPreparer.shared.dismiss(id: preparation.id)
                }
                .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 12, trailing: 20))
                .plainShelfRow()
                .transition(.opacity.combined(with: .move(edge: .top)))
            }

            scopedShelfItems
                // Replacing this one grouped subtree gives SwiftUI an actual
                // entering/leaving view to animate instead of asking List to
                // guess a transition from unrelated row mutations.
                .id(scopeIdentity)
                .transition(collectionZoomTransition)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        // Not 0 — AppKit's table rejects a zero row height outright
        // ("Negative values for setRowHeight: not allowed"), which is what a
        // literal reading of "let the cards size themselves" produced first.
        .environment(\.defaultMinListRowHeight, 1)
        .bookDropTarget(
            isTargeted: $dropTargeted,
            accent: LibraryPalette.accent(scheme),
            cornerRadius: 0
        ) { urls in
            for url in urls { importBook(at: url) }
        }
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            Text("YOUR LIBRARY")
                .font(.system(size: 10.5, weight: .semibold))
                .tracking(1.8)
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
            Spacer()
            Button {
                collectionDraft = ""
                creatingCollection = true
            } label: {
                Label(currentCollection == nil ? "New Collection" : "New Subcollection", systemImage: "folder.badge.plus")
                    .font(.system(size: 12, weight: .medium))
            }
            .buttonStyle(.borderless)
            Button {
                linkDraft = ""
                importingLink = true
            } label: {
                Label("Import from Link", systemImage: "link.badge.plus")
                    .font(.system(size: 12, weight: .medium))
            }
            .buttonStyle(.borderless)
            Button {
                showImporter = true
            } label: {
                Label("Import Book", systemImage: "plus")
                    .font(.system(size: 12, weight: .medium))
            }
            .buttonStyle(.bordered)
            .tint(LibraryPalette.accent(scheme))
            // Not disabled while a preparation runs. `BookPreparer` keeps one
            // entry per book precisely so a second import can start (see its
            // `active` collection), so the gate was guarding nothing — it only
            // greyed the button out for the length of an extraction, silently,
            // with no label to say why or how long. A reader who has two books
            // to add is left clicking a dead control.
        }
    }

    private var currentCollection: LibraryCollection? { collectionTrail.last }

    private var collectionPromptTitle: String {
        currentCollection == nil ? "New Collection" : "New Subcollection"
    }

    /// Root deliberately means uncontained items only. A collection is not a
    /// tag or a second sort order: entering it narrows the shelf to precisely
    /// its direct children, while the breadcrumb provides the way back out.
    private var scopeBooks: [Book] {
        if let currentCollection { return currentCollection.books }
        return books.filter { $0.collection == nil }
    }

    private var scopeCollections: [LibraryCollection] {
        let children: [LibraryCollection]
        if let currentCollection {
            children = currentCollection.childCollections
        } else {
            children = collections.filter { $0.parent == nil }
        }
        return children.sorted { $0.createdAt < $1.createdAt }
    }

    private var scopeHero: Book? {
        scopeBooks.filter(hasStarted).max { lastActivity($0) < lastActivity($1) }
            ?? scopeBooks.sorted { lastActivity($0) > lastActivity($1) }.first
    }

    private var scopeRest: [Book] {
        guard let scopeHero else { return [] }
        return scopeBooks
            .filter { $0.persistentModelID != scopeHero.persistentModelID }
            .sorted { lastActivity($0) > lastActivity($1) }
    }

    private var scopeIdentity: PersistentIdentifier? {
        currentCollection?.persistentModelID
    }

    private var collectionZoomTransition: AnyTransition {
        let enteringEdge: Edge = collectionZoomForward ? .trailing : .leading
        let leavingEdge: Edge = collectionZoomForward ? .leading : .trailing
        return .asymmetric(
            insertion: .opacity
                .combined(with: .scale(scale: 0.94, anchor: collectionZoomForward ? .trailing : .leading))
                .combined(with: .move(edge: enteringEdge)),
            removal: .opacity
                .combined(with: .scale(scale: 1.035, anchor: collectionZoomForward ? .leading : .trailing))
                .combined(with: .move(edge: leavingEdge))
        )
    }

    @ViewBuilder
    private var scopedShelfItems: some View {
        if let hero = scopeHero {
            heroCard(hero)
                .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 8, trailing: 20))
                .plainShelfRow()
        }

        if !scopeCollections.isEmpty {
            Section {
                ForEach(scopeCollections) { collection in
                    collectionRow(collection)
                        .listRowInsets(EdgeInsets(top: 2, leading: 10, bottom: 2, trailing: 4))
                        .plainShelfRow()
                }
            } header: {
                Text(currentCollection == nil ? "COLLECTIONS" : "INSIDE THIS COLLECTION")
                    .font(.system(size: 10, weight: .semibold))
                    .tracking(1.5)
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                    .padding(.top, 14)
                    .padding(.leading, 20)
                    .listRowInsets(EdgeInsets())
                    .plainShelfRow()
            }
        }

        if !scopeRest.isEmpty {
            Section {
                ForEach(scopeRest) { book in
                    bookRow(book)
                        .listRowInsets(EdgeInsets(top: 2, leading: 10, bottom: 2, trailing: 4))
                        .plainShelfRow()
                }
                .onDelete { offsets in
                    if let i = offsets.first { pendingDeletion = scopeRest[i] }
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

        if currentCollection != nil, scopeBooks.isEmpty, scopeCollections.isEmpty {
            VStack(spacing: 7) {
                Image(systemName: "folder")
                    .font(.system(size: 20, weight: .light))
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                Text("This collection is empty")
                    .font(.system(.callout, design: .serif))
                    .foregroundStyle(LibraryPalette.ink(scheme))
                Text("Add a book from its menu, or make a subcollection.")
                    .font(.system(size: 11.5))
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 42)
            .listRowInsets(EdgeInsets(top: 10, leading: 20, bottom: 10, trailing: 20))
            .plainShelfRow()
        }
    }

    private var collectionBreadcrumbs: some View {
        HStack(spacing: 6) {
            Button("Library") { zoomOut(to: nil) }
                .buttonStyle(.plain)
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
            ForEach(collectionTrail) { collection in
                Image(systemName: "chevron.right")
                    .font(.system(size: 8, weight: .semibold))
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme).opacity(0.7))
                Button(collection.title) { zoomOut(to: collection) }
                    .buttonStyle(.plain)
                    .font(.system(size: 12, weight: collection === currentCollection ? .semibold : .regular))
                    .foregroundStyle(LibraryPalette.ink(scheme))
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .contain)
    }

    private func collectionRow(_ collection: LibraryCollection) -> some View {
        Button { zoom(into: collection) } label: {
            HStack(spacing: 14) {
                Image(systemName: "folder.fill")
                    .font(.system(size: 20, weight: .light))
                    .foregroundStyle(LibraryPalette.accent(scheme))
                    .frame(width: 44, height: 48)
                    .background(LibraryPalette.accent(scheme).opacity(scheme == .dark ? 0.13 : 0.09), in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text(collection.title)
                        .font(.system(.callout, design: .serif).weight(.medium))
                        .foregroundStyle(LibraryPalette.ink(scheme))
                        .lineLimit(1)
                    Text(collectionSummary(collection))
                        .font(.system(size: 11.5))
                        .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableCardStyle(cornerRadius: 12, scheme: scheme))
        .background {
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(LibraryPalette.card(scheme).opacity(0.32))
        }
        .contextMenu { collectionMenu(for: collection) }
        .accessibilityHint("Opens collection")
    }

    private func collectionSummary(_ collection: LibraryCollection) -> String {
        let books = collection.books.count
        let folders = collection.childCollections.count
        let bookPart = "\(books) \(books == 1 ? "book" : "books")"
        guard folders > 0 else { return bookPart }
        return "\(bookPart) · \(folders) \(folders == 1 ? "collection" : "collections")"
    }

    @ViewBuilder
    private func collectionMenu(for collection: LibraryCollection) -> some View {
        Menu("Move to Collection") {
            Button("Library Root") { move(collection, to: nil) }
            ForEach(collections.filter { collection.canMove(to: $0) }) { destination in
                Button(collectionPathLabel(destination)) { move(collection, to: destination) }
            }
        }
        Button("Delete Collection…", role: .destructive) { pendingCollectionDeletion = collection }
    }

    @ViewBuilder
    private func bookCollectionMenu(for book: Book) -> some View {
        Menu("Move to Collection") {
            Button("Library Root") { move(book, to: nil) }
            ForEach(collections) { destination in
                Button(collectionPathLabel(destination)) { move(book, to: destination) }
            }
        }
    }

    private func zoom(into collection: LibraryCollection) {
        clearHover()
        collectionZoomForward = true
        withAnimation(.snappy(duration: 0.32, extraBounce: 0.06)) {
            collectionTrail.append(collection)
        }
    }

    private func zoomOut(to collection: LibraryCollection?) {
        clearHover()
        collectionZoomForward = false
        withAnimation(.snappy(duration: 0.28, extraBounce: 0)) {
            guard let collection else {
                collectionTrail.removeAll()
                return
            }
            guard let index = collectionTrail.firstIndex(where: { $0 === collection }) else { return }
            if index + 1 < collectionTrail.count {
                collectionTrail.removeSubrange((index + 1)..<collectionTrail.count)
            }
        }
    }

    private func createCollection() {
        let title = collectionDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        defer { collectionDraft = "" }
        guard !title.isEmpty else { return }
        let collection = LibraryCollection(title: title)
        context.insert(collection)
        try? collection.move(to: currentCollection)
        try? context.save()
    }

    private func move(_ book: Book, to collection: LibraryCollection?) {
        book.move(to: collection)
        try? context.save()
    }

    private func move(_ collection: LibraryCollection, to destination: LibraryCollection?) {
        guard collection.canMove(to: destination) else { return }
        try? collection.move(to: destination)
        try? context.save()
    }

    /// A title is not an identity. A flat context-menu picker needs enough
    /// ancestry to tell two collections named “SWE” apart without making the
    /// primary shelf rows carry noisy path chrome.
    private func collectionPathLabel(_ collection: LibraryCollection) -> String {
        var parts: [String] = []
        var cursor: LibraryCollection? = collection
        var visited = Set<ObjectIdentifier>()
        while let current = cursor, visited.insert(ObjectIdentifier(current)).inserted {
            parts.append(current.title)
            cursor = current.parent
        }
        return (["Library"] + parts.reversed()).joined(separator: " / ")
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
            .buttonStyle(PressableCardStyle(cornerRadius: 20, scheme: scheme))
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
            Button("Rename…") { beginRename(book) }
            bookCollectionMenu(for: book)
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
            .buttonStyle(PressableCardStyle(cornerRadius: 12, scheme: scheme))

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
            Button("Rename…") { beginRename(book) }
            bookCollectionMenu(for: book)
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
        // `.opacity(0)` hides a button from the eye and from nobody else: the
        // view still takes clicks and still answers VoiceOver. So a click near
        // a row's right edge — or one landing after the pointer left and the
        // fade had not finished — opened a delete confirmation for a book the
        // reader was not pointing at, and a screen reader read out a trash
        // button per row with no way to know it was invisible. Hit testing and
        // accessibility follow the same condition the opacity does, so
        // "revealed on hover" means one thing to all three.
        .allowsHitTesting(hovered == book.persistentModelID)
        .accessibilityHidden(hovered != book.persistentModelID)
        .animation(.easeOut(duration: 0.12), value: hovered)
        .help("Delete “\(book.title)”")
        .accessibilityLabel("Delete \(book.title)")
        #endif
    }

    private func open(_ book: Book, resumeAnswered: Bool) {
        // Let the pointer go before the shelf does. Navigation removes this
        // view without ever delivering `onHover(false)`, so an outstanding
        // cursor push would follow the reader into the reading view.
        clearHover()
        path.append(OpenBook(book: book, resumeAnswered: resumeAnswered))
    }

    private func isHovered(_ book: Book) -> Bool {
        hovered == book.persistentModelID
    }

    /// Hover state and the pointer shape, kept as one thing.
    ///
    /// `NSCursor` is a stack, so every push owes a pop — and the naive
    /// "push on enter, pop on leave" comes apart the moment two rows' tracking
    /// areas overlap and the enter for the second arrives before the exit for
    /// the first. Binding the stack depth to `hovered` instead makes the
    /// invariant checkable by reading three lines: there is exactly one push
    /// outstanding whenever `hovered` is non-nil, and none when it is nil.
    private func track(hover inside: Bool, on book: Book) {
        let id = book.persistentModelID
        if inside {
            if hovered == nil { pushPointingHand() }
            hovered = id
        } else if hovered == id {
            clearHover()
        }
    }

    private func clearHover() {
        guard hovered != nil else { return }
        hovered = nil
        popPointingHand()
    }

    private func pushPointingHand() {
        #if os(macOS)
        NSCursor.pointingHand.push()
        #endif
    }

    private func popPointingHand() {
        #if os(macOS)
        NSCursor.pop()
        #endif
    }

    // MARK: Importing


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
            Text("Import a PDF, Markdown book, or static book link — and Freeloader paces it word\nby word, explains what you highlight, and checks what stuck.")
                .font(.system(size: 12.5))
                .multilineTextAlignment(.center)
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                .padding(.top, 8)

            Button {
                showImporter = true
            } label: {
                Label("Import a Book", systemImage: "plus")
                    .font(.system(size: 13, weight: .medium))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
            }
            .buttonStyle(.borderedProminent)
            .tint(LibraryPalette.accent(scheme))
            .padding(.top, 22)

            // No stacked `.opacity` here. `inkQuiet` is already a translucent
            // ink, so dimming it again multiplied down to roughly 0.48 alpha —
            // about 2.8:1 in light mode, under WCAG AA — on the single line
            // that saves a reader from importing a scanned book three times in
            // a row. This line's whole value is being read *before* the
            // failure, so it does not get to be the faintest thing on screen.
            Text("Text-based PDFs, Markdown files or folders, and static HTML books are supported. Scanned books aren’t supported yet.")
                .font(.system(size: 10.5))
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                .padding(.top, 14)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(32)
        // The empty shelf is the likeliest place for a first drop — the reader
        // has nothing yet and a file in hand — so it accepts one on the same
        // terms as the populated shelf rather than sending them to the panel.
        .bookDropTarget(
            isTargeted: $dropTargeted,
            accent: LibraryPalette.accent(scheme),
            cornerRadius: 22
        ) { urls in
            for url in urls { importBook(at: url) }
        }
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
        // Committed here rather than left to autosave. The wiki files and the
        // cover cache entry are already gone by this line — those deletions are
        // immediate and irreversible — so a crash or a force-quit before the
        // next autosave leaves the store holding a book whose notes and cover
        // no longer exist. Saving now keeps the two halves of "delete" from
        // being separable.
        try? context.save()
        pendingDeletion = nil
    }

    /// A collection is a shelf arrangement, not ownership of its contents.
    /// Evacuate direct children before deletion so a reader never loses a book
    /// merely because they removed the folder that grouped it.
    private func delete(_ collection: LibraryCollection) {
        let destination = collection.parent
        for book in collection.books { book.move(to: destination) }
        for child in collection.childCollections {
            // The model owns the cycle check; the parent is always a legal
            // destination here because it was this collection's own parent.
            try? child.move(to: destination)
        }
        collectionTrail.removeAll { $0 === collection }
        context.delete(collection)
        try? context.save()
        pendingCollectionDeletion = nil
    }

    /// Open the rename field on `book`, seeded with the title it has now — the
    /// common edit is a correction to the guess, not a fresh name.
    private func beginRename(_ book: Book) {
        renameDraft = book.title
        renaming = book
    }

    private func commitRename() {
        guard let book = renaming else { return }
        renaming = nil
        let trimmed = renameDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        // An empty field is a slip, not an instruction to have a nameless book.
        guard !trimmed.isEmpty, trimmed != book.title else { return }
        book.title = trimmed
        try? context.save()
    }

    // MARK: Opening from Finder

    /// One file is a question; several are a decision.
    ///
    /// Double-clicking a single PDF is someone asking *what is this* — they
    /// have not agreed to keep it, and answering by silently filing it on their
    /// shelf answers a question they did not ask. So it opens as a preview, and
    /// the `+` in the reader is where keeping it gets decided.
    ///
    /// Selecting six files and choosing Open is the opposite: nobody previews
    /// six books. That is an import, and it behaves as one.
    private func drainOpenRequests() {
        let urls = openRequests.take()
        guard !urls.isEmpty else { return }
        if urls.count == 1, let url = urls.first {
            preview(url)
        } else {
            for url in urls { importBook(at: url) }
        }
    }

    private func preview(_ url: URL) {
        Task {
            // Preparation is the ordinary one — same stages, same warm typeset,
            // same card on the shelf while it runs. The reader watching a file
            // they double-clicked get ready is the correct thing for the shelf
            // to be showing, even though the book itself never lands on it.
            switch await BookPreparer.shared.importAndPrepare(
                url: url, asPreview: true, into: context
            ) {
            case .success(let book):
                // `resumeAnswered` because there is nothing to resume: a file
                // opened seconds ago has no reading history to offer back.
                path.append(OpenBook(book: book, resumeAnswered: true))
                #if os(macOS)
                // The shelf that claimed the file is not necessarily the one in
                // front — the request is claimed the moment it lands, which can
                // be before the window Finder's open just raised has finished
                // appearing. Rather than arbitrate who deserves it, whoever
                // takes it comes forward with it.
                NSApp.activate()
                hostWindow?.makeKeyAndOrderFront(nil)
                #endif
            case .failure:
                // Same contract as `importBook(at:)` — the preparation card
                // already carries the failure in place.
                break
            }
        }
    }

    /// The single door for every URL the system hands the app, of which there
    /// are two kinds and they must not be confused for each other.
    ///
    /// This dispatch is load-bearing, and it was learned the hard way: adding
    /// `onOpenURL` anywhere in the scene makes SwiftUI take over URL delivery
    /// wholesale, and `NSApplicationDelegate.application(_:open:)` starts
    /// receiving an EMPTY array — so the extension route silently broke every
    /// Finder open, with no error anywhere, the file simply never arriving. The
    /// delegate is kept as the cold-launch path, but anything that reaches the
    /// scene is sorted here rather than assumed to be a web route.
    private func openIncomingURL(_ url: URL) {
        if url.isFileURL {
            // Through the mailbox, not straight to `preview` — `onOpenURL` can
            // fire in more than one window, and the mailbox is where "one file,
            // one preview" is decided.
            openRequests.offer([url])
            drainOpenRequests()
        } else {
            openExtensionRoute(url)
        }
    }

    private func openExtensionRoute(_ route: URL) {
        guard let source = FreeloaderExtensionRoute.sourceURL(from: route) else { return }
        Task {
            switch await BookPreparer.shared.importHTMLAndPrepare(
                url: source, asPreview: true, into: context
            ) {
            case .success(let books):
                guard let book = books.first else { return }
                path.append(OpenBook(book: book, resumeAnswered: true))
            case .failure:
                // As with every import path, the preparation card owns the
                // failure message and remains visible on the shelf.
                break
            }
        }
    }

    private func importBook(at url: URL) {
        // Membership follows the place where the import began, even when the
        // reader navigates elsewhere while extraction is still running.
        let destination = currentCollection
        Task {
            // Ticket 27: `importAndPrepare` returns once the book is persisted
            // and keeps typesetting chapter 1 in the background, so wiki
            // generation — a separate, minutes-long, non-blocking lane — is
            // kicked off here rather than waiting behind the readiness bar.
            switch await BookPreparer.shared.importAndPrepare(url: url, into: context) {
            case .success(let book):
                book.move(to: destination)
                try? context.save()
                WikiGenerator.shared.ensureWiki(for: book)
                SubjectClassifier.shared.ensureSubject(for: book)
                // Ticket 32: minutes-long, invisible, never blocks reading —
                // the same lane shape as the two above. Measurement is why it
                // is here and not inside the import (see StructureRefiner).
                StructureRefiner.shared.ensureStructure(for: book)
            case .failure:
                // Nothing to raise here, deliberately. `importAndPrepare` has
                // already turned this exact error into a failed
                // `PreparationCard`, which `PreparationCard` documents as the
                // only surface a preparation failure gets — it degrades in
                // place so the reader can still see which book failed and how
                // far it got. Setting `importError` as well produced an alert
                // saying the same sentence, over the card already saying it:
                // the reader dismissed the dialog and found its twin
                // underneath. One failure, one report.
                break
            }
        }
    }

    /// The shelf owns validation and the entry affordance; ticket 52's HTML
    /// adapter owns everything after this seam. It must not be sent through
    /// `importBook(at:)`: that dispatcher is deliberately filesystem-format
    /// based, and treating an https URL as a PDF would make a bad failure look
    /// like a supported import.
    private func importLink() {
        defer { linkDraft = "" }
        let value = linkDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: value),
              let scheme = url.scheme?.lowercased(),
              (scheme == "https" || scheme == "http"),
              url.host != nil else {
            importError = "Enter a complete http or https link."
            return
        }
        handOffHTMLImport(url)
    }

    private func handOffHTMLImport(_ url: URL) {
        let destination = currentCollection
        Task {
            switch await BookPreparer.shared.importHTMLAndPrepare(
                url: url, parentCollection: destination, into: context
            ) {
            case .success(let books):
                for book in books {
                    WikiGenerator.shared.ensureWiki(for: book)
                    SubjectClassifier.shared.ensureSubject(for: book)
                    // HTML headings and blocks are declared by the source, so
                    // persistence stamps the structure-refinement gate and
                    // this call becomes a cheap no-op. Keeping the same lane
                    // kickoff as file imports avoids a source-shaped UI path.
                    StructureRefiner.shared.ensureStructure(for: book)
                }
            case .failure:
                // The preparation card already carries the exact URL/import
                // failure in place, matching PDF and Markdown behavior.
                break
            }
        }
    }
}

/// The shelf's answer to "did that click land?".
///
/// `.plain` was the right call for *colour* — it keeps AppKit's blue selection
/// off a card the shelf paints itself — but it takes the pressed state with it,
/// and on a custom label there is nothing left to supply one. A 132pt hero card
/// that does not move at all under the pointer reads as decoration until it
/// suddenly navigates, which is the wrong order for the app's single most-used
/// gesture.
///
/// So: the smallest honest acknowledgement. A 1.5% scale is under the threshold
/// at which motion draws attention to itself, and a barely-there ink wash gives
/// the touch targets on iPad something to show where a scale alone is hard to
/// see against a moving finger. Both settle in 120ms — the feedback has to be
/// finished before the push it precedes.
private struct PressableCardStyle: ButtonStyle {
    let cornerRadius: CGFloat
    let scheme: ColorScheme

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background {
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(
                        LibraryPalette.ink(scheme)
                            .opacity(configuration.isPressed ? 0.06 : 0)
                    )
            }
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

private extension View {
    /// Strips a List row back to a bare canvas so the shelf's own cards are
    /// the only chrome on screen.
    func plainShelfRow() -> some View {
        listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
    }

    /// The shelf accepts a dragged PDF, Markdown file, or Markdown folder.
    ///
    /// For an app whose entire input is one file type, drag-and-drop is the
    /// gesture a reader tries first and the one that had no answer — a dropped
    /// book simply bounced back to the Finder, which reads as a refusal rather
    /// than as an absent feature.
    ///
    /// Non-PDFs are rejected by returning false rather than accepted and failed
    /// later: the drag itself then declines the file, so the reader is told
    /// before they let go instead of by an error card afterwards. The highlight
    /// borrows the dashed accent border from the empty shelf's own placeholder
    /// slots, so "a book goes here" is drawn the same way in both states, and it
    /// is `allowsHitTesting(false)` so it can never eat the drop it is
    /// advertising.
    func bookDropTarget(
        isTargeted: Binding<Bool>,
        accent: Color,
        cornerRadius: CGFloat,
        onDrop: @escaping ([URL]) -> Void
    ) -> some View {
        dropDestination(for: URL.self) { urls, _ in
            let books = urls.filter { ImportFormat.forURL($0) != nil }
            guard !books.isEmpty else { return false }
            onDrop(books)
            return true
        } isTargeted: { targeted in
            isTargeted.wrappedValue = targeted
        }
        .overlay {
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .strokeBorder(accent, style: StrokeStyle(lineWidth: 2, dash: [7, 6]))
                .padding(cornerRadius > 0 ? 10 : 3)
                .opacity(isTargeted.wrappedValue ? 1 : 0)
                .allowsHitTesting(false)
                .animation(.easeOut(duration: 0.15), value: isTargeted.wrappedValue)
        }
    }
}

#Preview {
    LibraryView()
        .modelContainer(for: Book.self, inMemory: true)
}
