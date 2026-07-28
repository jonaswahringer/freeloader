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
    @Environment(\.modelContext) private var context
    @Environment(\.colorScheme) private var scheme
    @Query(sort: \Book.addedAt, order: .reverse) private var books: [Book]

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
                allowedContentTypes: [.pdf],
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
                LibraryCommandActions(importPDF: { showImporter = true })
            )
    }

    private var navigation: some View {
        NavigationStack(path: $path) {
            Group {
                if books.isEmpty && BookPreparer.shared.active.isEmpty {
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
        .pdfDropTarget(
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
                showImporter = true
            } label: {
                Label("Import PDF", systemImage: "plus")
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
            Text("Import a PDF — or drag one here — and Freeloader paces it word\nby word, explains what you highlight, and checks what stuck.")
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

            // No stacked `.opacity` here. `inkQuiet` is already a translucent
            // ink, so dimming it again multiplied down to roughly 0.48 alpha —
            // about 2.8:1 in light mode, under WCAG AA — on the single line
            // that saves a reader from importing a scanned book three times in
            // a row. This line's whole value is being read *before* the
            // failure, so it does not get to be the faintest thing on screen.
            Text("Text-based PDFs only — scanned books aren’t supported yet.")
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
        .pdfDropTarget(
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

    private func importBook(at url: URL) {
        Task {
            // Ticket 27: `importAndPrepare` returns once the book is persisted
            // and keeps typesetting chapter 1 in the background, so wiki
            // generation — a separate, minutes-long, non-blocking lane — is
            // kicked off here rather than waiting behind the readiness bar.
            switch await BookPreparer.shared.importAndPrepare(url: url, into: context) {
            case .success(let book):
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

    /// The shelf accepts a dragged PDF.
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
    func pdfDropTarget(
        isTargeted: Binding<Bool>,
        accent: Color,
        cornerRadius: CGFloat,
        onDrop: @escaping ([URL]) -> Void
    ) -> some View {
        dropDestination(for: URL.self) { urls, _ in
            let pdfs = urls.filter { $0.pathExtension.lowercased() == "pdf" }
            guard !pdfs.isEmpty else { return false }
            onDrop(pdfs)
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
