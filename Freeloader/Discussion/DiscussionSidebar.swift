import SwiftUI

// The record of the exchange (ticket 41) — a side panel beside the page, not a
// popover over it.
//
// 0.5s: a narrow cool-toned column down the right of the lit page, listing what
// you looked up, what you were asked, and how it went, in the order you met
// them. User: a reader mid-book who wants to see the shape of their own
// engagement with it. Emotional intent: a LEDGER, quiet and complete — nothing
// here congratulates or scolds, it just says what happened.
//
// Why a panel and not the popover it replaces: a popover is a thing you dismiss
// in order to use the page, and this is a record *about* the page, so the page
// must stay lit beside it. That is ticket 33's reason for the search panel,
// verbatim, and this borrows its whole chrome — same width, same shelf
// gradient, same leading hairline, same cool room. Two book-anchored lists in
// one app should read as the same list twice, so the rows also borrow ticket
// 39's chapter-led kicker.
//
// Book order is the default (decision 2): the mental index of a book read over
// two weeks is the book, not the calendar. It sorts rather than groups —
// chapter headers would say what every row's kicker already says.

struct DiscussionSidebar: View {
    @Environment(\.colorScheme) private var scheme

    let entries: [RecordEntry]
    /// Chapter titles for the rows' kickers — the `NotesList` convention.
    let chapterTitles: [Int: String]
    @Binding var order: RecordOrder
    let onOpen: (RecordEntry) -> Void
    let onJump: (RecordEntry) -> Void
    let onDelete: (RecordEntry) -> Void
    let onClose: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            orderControl
            status
            Divider().overlay(LibraryPalette.hairline(scheme))
            if sorted.isEmpty { empty } else { list }
        }
        .frame(width: SearchTunables.panelWidth)
        .background(LibraryPalette.shelfGradient(scheme))
        .overlay(alignment: .leading) {
            Rectangle()
                .fill(LibraryPalette.hairline(scheme))
                .frame(width: 1)
        }
    }

    private var sorted: [RecordEntry] {
        let all = entries.sorted(
            by: order == .book ? RecordEntry.bookOrder : RecordEntry.recentOrder
        )
        return Array(all.prefix(RecordBuilder.maxEntries))
    }

    // MARK: Chrome

    private var header: some View {
        HStack {
            Text("Your Record")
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
            .keyboardShortcut(.cancelAction)
        }
        .padding(.horizontal, 16)
        .padding(.top, 14)
        .padding(.bottom, 10)
    }

    /// Two words, not a segmented control: the panel is 330pt and a segmented
    /// control at this width is mostly chrome. Session-only — a list order is
    /// a momentary question ("what did I just do?" vs "where was I?"), not a
    /// standing preference, and the app has no settings surface to keep it in.
    private var orderControl: some View {
        HStack(spacing: 14) {
            ForEach(RecordOrder.allCases, id: \.self) { candidate in
                Button {
                    order = candidate
                } label: {
                    Text(candidate.label)
                        .font(.system(size: 11, weight: .semibold))
                        .tracking(0.6)
                        .foregroundStyle(order == candidate
                            ? LibraryPalette.accent(scheme)
                            : LibraryPalette.inkQuiet(scheme))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help(candidate.help)
            }
            Spacer()
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }

    private var status: some View {
        Text(summary)
            .font(.system(size: 11))
            .monospacedDigit()
            .foregroundStyle(LibraryPalette.inkQuiet(scheme))
            .padding(.horizontal, 16)
            .padding(.bottom, 10)
    }

    /// Says what it is not showing rather than letting the reader scroll to a
    /// false bottom (ticket 33's rule).
    private var summary: String {
        let total = entries.count
        if total > RecordBuilder.maxEntries {
            return "Most recent \(RecordBuilder.maxEntries) of \(total)"
        }
        return total == 1 ? "1 entry" : "\(total) entries"
    }

    private var empty: some View {
        VStack(spacing: 9) {
            Image(systemName: "bubble.left.and.bubble.right")
                .font(.system(size: 22))
                .foregroundStyle(.tertiary)
            // Names the thing the toolbar button and the header both name. The
            // sibling lists say "No discussions yet" / "No notes yet"; a panel
            // called Your Record saying "Nothing here yet" was the only one of
            // the three that didn't say what was missing.
            Text("No record yet")
                .font(.system(size: 13, weight: .semibold, design: .serif))
                .foregroundStyle(LibraryPalette.ink(scheme))
            Text("Look a passage up, or answer a check-in at the end of a section.")
                .font(.caption)
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                .multilineTextAlignment(.center)
        }
        .padding(26)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
    }

    private var list: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(sorted) { entry in
                    RecordRow(
                        entry: entry,
                        chapterTitle: chapterTitles[entry.chapterIndex ?? -1],
                        scheme: scheme,
                        onOpen: { onOpen(entry) },
                        onJump: { onJump(entry) },
                        onDelete: { onDelete(entry) }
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

enum RecordOrder: String, CaseIterable {
    case book
    case recent

    var label: String {
        switch self {
        case .book: "BOOK ORDER"
        case .recent: "RECENT"
        }
    }

    var help: String {
        switch self {
        case .book: "In the order you met them in the book"
        case .recent: "Newest first"
        }
    }
}

// MARK: - One row

/// Four kinds, one row shape. The parts that vary are the glyph, the question
/// line and what comes back; the parts that don't are the chapter kicker and
/// the two affordances. Finding a shape that carries a looked-up word, a
/// graded paragraph and a scored set without becoming four unrelated cards is
/// the design work in this ticket — what makes it possible is that all four
/// are the same thing underneath: something was asked, something came back.
private struct RecordRow: View {
    let entry: RecordEntry
    let chapterTitle: String?
    let scheme: ColorScheme
    let onOpen: () -> Void
    let onJump: () -> Void
    let onDelete: () -> Void

    /// Set by a Delete on a multi-turn thread — see `requestDelete`.
    @State private var confirming = false

    var body: some View {
        // Tap reopens (ticket 08's behaviour, position untouched); the jump is
        // a separate, smaller affordance — decision 3. Reopening a thread must
        // keep resuming the persisted CLI session, so it is emphatically NOT
        // re-implemented as an inline expansion here.
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 4) {
                kicker
                Text(entry.question)
                    .font(.system(size: 12.5, weight: .medium, design: .serif))
                    .foregroundStyle(LibraryPalette.ink(scheme))
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if let answer = entry.answer {
                    Text(answer)
                        .font(.system(size: 11.5, design: .serif))
                        .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.leading, 16)
            // The jump affordance is an OVERLAY rather than the last item in
            // the kicker, because a plain-styled Button inside a Button is not
            // reliably tappable — so the row has to keep its corner clear by
            // hand or the verdict runs underneath the arrow (it did).
            .padding(.trailing, entry.isJumpable ? 30 : 16)
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .overlay(alignment: .topTrailing) { jumpButton }
        .contextMenu { menu }
        .confirmationDialog(
            "Delete this discussion?",
            isPresented: $confirming,
            titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive, action: onDelete)
            Button("Keep", role: .cancel) {}
        } message: {
            Text("“\(entry.question)” and the \(turnCount) messages that followed. This can’t be undone.")
        }
    }

    /// A one-answer lookup deletes on the spot — it is a row, and re-asking it
    /// costs one click. A thread the reader followed up on is a conversation
    /// they had with the book, and the context menu sits one slip away from
    /// the row's own tap target, with no undo behind it.
    private var turnCount: Int {
        guard case .thread(let thread) = entry.payload else { return 0 }
        return thread.messages.count
    }

    private func requestDelete() {
        if turnCount > 1 { confirming = true } else { onDelete() }
    }

    private var kicker: some View {
        HStack(spacing: 5) {
            Image(systemName: entry.kind.glyph)
                .font(.system(size: 8, weight: .bold))
            Text(entry.kind.label)
                .font(.system(size: 9, weight: .bold))
                .tracking(1.6)
            if let place {
                Text(place)
                    .font(.system(size: 9, weight: .medium))
                    .tracking(0.5)
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            if let verdict = entry.verdict {
                Text(verdict.label.uppercased())
                    .font(.system(size: 8.5, weight: .bold))
                    .tracking(1)
                    .foregroundStyle(verdict == .revisit
                        ? LibraryPalette.inkQuiet(scheme)
                        : LibraryPalette.accent(scheme))
                    .lineLimit(1)
            } else if let status = entry.status {
                Text(status)
                    .font(.system(size: 8.5, weight: .bold))
                    .tracking(1)
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                    .lineLimit(1)
            }
        }
        .foregroundStyle(LibraryPalette.accent(scheme).opacity(0.85))
    }

    /// Ticket 39's convention: the chapter, as the book names it. An entry with
    /// no anchor says so rather than claiming chapter 1.
    private var place: String? {
        guard entry.chapterIndex != nil else { return "· UNPLACED" }
        guard let chapterTitle, !chapterTitle.isEmpty else { return nil }
        return "· \(chapterTitle.uppercased())"
    }

    @ViewBuilder
    private var jumpButton: some View {
        if entry.isJumpable {
            Button(action: onJump) {
                Image(systemName: "arrow.turn.down.right")
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                    .frame(width: 24, height: 24)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("Go to this spot in the book")
            .padding(.trailing, 6)
            .padding(.top, 6)
        }
    }

    @ViewBuilder
    private var menu: some View {
        switch entry.payload {
        case .thread:
            Button("Delete Discussion", role: .destructive, action: requestDelete)
        case .retention:
            // Decision 6, and it is a feature rather than a side effect: the
            // once-per-section gate reads exactly this table, so deleting the
            // result is the only way to be asked again. The menu says so out
            // loud instead of leaving it to be discovered.
            Button("Delete — this section can ask again",
                   role: .destructive, action: onDelete)
        case .retentionDraft:
            Button("Discard saved answer", role: .destructive, action: onDelete)
        case .quiz:
            // Deliberately not deletable: QuizAttempt rows ARE the five-set
            // budget (ticket 40), so deleting one refunds a Claude call.
            Text("Quiz sets stay on the record")
        }
    }
}
