import SwiftUI

// Ticket 33 — the find surface.
//
// This is the ONE overlay in the reading view that is not a scrimmed parchment
// card. Resume, Note, Retention and Define/Explain all dim the page behind
// them, and they are right to: each asks the reader a question, and the page
// can wait. Search doesn't ask anything — it *points*, and the page is the
// answer. So the panel takes width from the column instead of covering it, the
// text stays lit and readable beside it, and the reader watches the column move
// as they move down the list.
//
// Taking width (rather than floating over) also means the column genuinely
// re-lays out narrower, which is why every match stays correctly positioned:
// the highlight rides ticket 13's word frames, not a snapshot of them.
//
// It borrows the SHELF's cool 218° rather than the page's amber. The page has
// three amber treatments already (cursor, selection wash, note underline) and a
// fourth would be unreadable among them — but the choice is more than
// avoidance: cool in this app means *the app talking*, warm means *the book
// talking* (see LibraryPalette). A list of results is the app talking about the
// book, so it belongs in the cool room even while standing in the warm one.

struct SearchPanel: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @Bindable var controller: BookSearchController
    /// Focus lives in the parent: while the field holds the keyboard, the
    /// page's plain-key shortcuts (Space, arrows) must stand down or they
    /// swallow the reader's typing.
    @FocusState.Binding var fieldFocused: Bool
    let onOpen: (SearchHit) -> Void
    let onClose: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            field
            status
            Divider().overlay(LibraryPalette.hairline(scheme))
            list
        }
        // Live as you type: a new keystroke cancels the in-flight match before
        // it reaches the actor, so the debounce costs nothing when the reader
        // keeps typing and fires once when they stop.
        .task(id: controller.query) { await controller.search() }
        .frame(width: SearchTunables.panelWidth)
        .background(LibraryPalette.shelfGradient(scheme))
        .overlay(alignment: .leading) {
            Rectangle()
                .fill(LibraryPalette.hairline(scheme))
                .frame(width: 1)
        }
    }

    private var header: some View {
        HStack {
            Text("Find in Book")
                .font(.system(size: 12, weight: .semibold))
                .tracking(1.4)
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
            Spacer()
            Button(action: onClose) {
                Image(systemName: "xmark")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                    .frame(width: 22, height: 22)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("Close search")
        }
        .padding(.horizontal, 16)
        .padding(.top, 14)
        .padding(.bottom, 10)
    }

    private var field: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
            TextField("Search this book", text: $controller.query)
                .textFieldStyle(.plain)
                .font(.system(size: 14))
                .foregroundStyle(LibraryPalette.ink(scheme))
                .focused($fieldFocused)
                .onSubmit {
                    if let first = controller.results.hits.first { onOpen(first) }
                }
            if !controller.query.isEmpty {
                Button {
                    controller.query = ""
                    fieldFocused = true
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 12))
                        .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 10)
        .frame(height: 32)
        .background(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .fill(LibraryPalette.card(scheme))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(LibraryPalette.hairline(scheme))
        )
        .padding(.horizontal, 16)
    }

    /// One honest line. It never claims completeness it doesn't have: while the
    /// corpus is still being read it says so with a count, and when the result
    /// list has been clipped it says how much it is not showing rather than
    /// letting the reader scroll to a false bottom.
    @ViewBuilder
    private var status: some View {
        Group {
            if controller.isIndexing {
                Text("Reading the book — \(controller.indexedChapters) of \(controller.totalChapters) chapters")
            } else if controller.query.trimmingCharacters(in: .whitespaces).count
                        < SearchTunables.minQueryLength {
                Text("Type at least \(SearchTunables.minQueryLength) letters")
            } else if controller.results.hits.isEmpty {
                Text("No matches")
            } else if controller.results.isClipped {
                Text("First \(SearchTunables.maxBodyHits) of \(controller.results.totalBodyMatches) matches")
            } else {
                Text(matchSummary)
            }
        }
        .font(.system(size: 11))
        .monospacedDigit()
        .foregroundStyle(LibraryPalette.inkQuiet(scheme))
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 10)
    }

    private var matchSummary: String {
        let headings = controller.results.hits.filter { $0.kind == .heading }.count
        let body = controller.results.totalBodyMatches
        switch (headings, body) {
        case (0, 1): return "1 match"
        case (0, let b): return "\(b) matches"
        case (let h, 0): return h == 1 ? "1 title" : "\(h) titles"
        case (let h, let b):
            return "\(h) \(h == 1 ? "title" : "titles") · \(b) \(b == 1 ? "match" : "matches")"
        }
    }

    private var list: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(controller.results.hits) { hit in
                    SearchResultRow(
                        hit: hit,
                        scheme: scheme,
                        isLanded: controller.landedHitID == hit.id,
                        onOpen: { onOpen(hit) }
                    )
                    Divider()
                        .overlay(LibraryPalette.hairline(scheme))
                        .padding(.leading, 16)
                }
            }
        }
        .scrollContentBackground(.hidden)
    }
}

private struct SearchResultRow: View {
    let hit: SearchHit
    let scheme: ColorScheme
    let isLanded: Bool
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 5) {
                    if hit.kind == .heading {
                        Image(systemName: "number")
                            .font(.system(size: 8, weight: .bold))
                    } else if hit.kind == .code {
                        Image(systemName: "chevron.left.forwardslash.chevron.right")
                            .font(.system(size: 8, weight: .bold))
                    }
                    location
                        .font(.system(size: 10, weight: .medium))
                        .tracking(0.5)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
                .foregroundStyle(LibraryPalette.accent(scheme).opacity(0.85))

                snippet
                    .font(.system(
                        size: 12.5,
                        design: hit.kind == .code ? .monospaced : .serif
                    ))
                    .lineLimit(3)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(
                isLanded ? LibraryPalette.card(scheme) : Color.clear
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        // A 330pt panel truncates the section tail early on a long chapter
        // title, and the row has nowhere else to put it — so the full
        // breadcrumb lives one hover away rather than being lost.
        .help(fullLocation)
    }

    /// The untruncated breadcrumb, for the tooltip.
    private var fullLocation: String {
        guard let section = hit.sectionTitle, hit.kind != .heading,
              section.caseInsensitiveCompare(chapterName) != .orderedSame else {
            return chapterName
        }
        return "\(chapterName) › \(section)"
    }

    /// The kicker, ticket 39: **always chapter-led**, with the section as a
    /// quieter, truncatable tail.
    ///
    /// What it replaces chose *either* the section title or the chapter title
    /// depending on whether the section had one, which had three costs the
    /// reader paid: a body hit in a titled section never said which chapter it
    /// was in (in an 11-chapter book, "MEASURE TWICE" does not tell you where
    /// you are about to be sent); the kicker silently changed altitude between
    /// adjacent rows, because 8 of this book's 237 sections are legitimately
    /// untitled chapter openers; and the chapter never appeared at all.
    ///
    /// **No number is synthesised, and that reverses the ticket's own ask.**
    /// The ask was `Chapter_Num Chapter_Name`, and the app does hold a
    /// `Chapter.index` — but measuring the real book first (the habit ticket 38
    /// paid for) shows the extracted titles ALREADY carry the book's own
    /// numbering: `Chapter 1 · A Pragmatic Philosophy` … `Appendix A`, with
    /// `Front Matter` at index 0. Printing `index + 1` in front of those would
    /// read `10 · APPENDIX A` — wrong in the one place a number is supposed to
    /// help — and prefixing the ones that already say "Chapter 2" would say it
    /// twice. So the title is printed as the book prints it, and the only
    /// synthesised name is the house fallback for a chapter with no title at
    /// all (`NotesList`'s convention), which is a naming fallback rather than a
    /// claim about the book's numbering. Fake precision was already rejected
    /// twice on this row — the page number, and a synthetic word-count page.
    ///
    /// Heading hits (which sort first and wear a `#`) never repeat themselves:
    /// the snippet IS the title, so a chapter-title hit's kicker is the bare
    /// word CHAPTER, and a section-title hit's kicker stops at the chapter.
    private var location: Text {
        let chapter = chapterName.uppercased()
        switch hit.kind {
        case .heading where hit.sectionTitle == nil:
            // The snippet already prints the chapter's own title.
            return Text("CHAPTER")
        case .heading:
            return Text(chapter)
        case .body, .code:
            guard let section = hit.sectionTitle,
                  section.caseInsensitiveCompare(chapterName) != .orderedSame else {
                return Text(chapter)
            }
            // One line, two altitudes. The tail truncates first, so the
            // chapter — the thing this row was missing — is never the part
            // that gets cut.
            //
            // The separator is `›` and not the `·` the first build used,
            // because the extracted chapter titles CONTAIN a middle dot
            // ("Chapter 2 · A Pragmatic Approach"): with `·` the line read as
            // three peers and there was no way to see where the chapter ended
            // and the section began. A chevron reads as containment, which is
            // what the relationship actually is.
            return Text(chapter)
                + Text("  ›  ").foregroundColor(LibraryPalette.inkQuiet(scheme))
                + Text(section.uppercased())
                    .foregroundColor(LibraryPalette.inkQuiet(scheme))
        }
    }

    /// The chapter as the book names it, or the house fallback when the
    /// extractor produced an empty title (`closeChapter(nextTitle:)` can).
    private var chapterName: String {
        let title = hit.chapterTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        return title.isEmpty ? "Chapter \(hit.chapterIndex + 1)" : title
    }

    /// The matched run keeps full ink and weight; its context is quieter — so
    /// the eye finds the term without the row shouting.
    private var snippet: Text {
        Text(hit.before).foregroundColor(LibraryPalette.inkQuiet(scheme))
            + Text(hit.matched).foregroundColor(LibraryPalette.ink(scheme)).bold()
            + Text(hit.after).foregroundColor(LibraryPalette.inkQuiet(scheme))
    }
}
