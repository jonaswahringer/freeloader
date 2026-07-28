import SwiftUI
import SwiftData

// Define/Explain modal (ticket 08).
//
// 0.5s: a warm parchment card floating over the dimmed page — an amber
// DEFINE kicker, the reader's own words in serif quotes, and beneath a
// hairline, the answer settling in like a margin note.
// User: a reader who hit an unfamiliar term mid-flow; they want the answer
// and to get BACK to the page. Emotional intent: CALM — the page waits
// underneath, visibly; nothing about this feels like leaving the book.
//
// Anatomy: header (kind kicker + selected text + close) / transcript
// (answers in reading serif, follow-up questions as thin amber-barred
// asides, a three-dot thinking pulse, a quiet failure state with retry) /
// composer ("Ask a follow-up…"). Esc closes; the reading position underneath
// is untouched. The scrim closes too, but only when there is nothing to lose
// — with a half-typed follow-up or an answer in flight it refuses and the
// card shakes, because a dismissal that costs the reader something has to be
// the one they meant.

struct DiscussionModal: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.modelContext) private var modelContext

    let controller: DiscussionController
    let onClose: () -> Void

    @State private var draft = ""
    @State private var appeared = false
    /// Messages saved to notes during THIS presentation (already-saved ones
    /// are detected against the book's notes by content).
    @State private var savedInSession: Set<PersistentIdentifier> = []
    /// Ticket 31: how much of the book's wiki existed when this panel opened.
    /// Captured once — the caption describes this answer's grounding, so it
    /// must not tick upward while the reader is reading the answer.
    @State private var wikiReadiness: WikiReadiness?
    /// When the current wait began, so the thinking line can start counting
    /// once it has gone on long enough to feel like nothing is happening.
    @State private var thinkingSince: Date?
    /// Bumped to shake the card when the scrim refuses to close it.
    @State private var refusals: CGFloat = 0
    @FocusState private var composerFocused: Bool

    private var thread: DiscussionThread { controller.thread }

    var body: some View {
        // Ticket 12: one hash of the passage's already-saved answers per body
        // pass. `isSaved` used to walk every note in the book, for every
        // assistant message, on every render — a thread of eight answers in a
        // book of two hundred notes did that sixteen hundred times a frame.
        let savedTexts = savedAnswerTexts

        return ZStack {
            ReadingPalette.scrim(scheme)
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture(perform: dismissFromScrim)
                .opacity(appeared ? 1 : 0)

            panel(savedTexts: savedTexts)
                .padding(28)
                .scaleEffect(appeared ? 1 : 0.965, anchor: .center)
                .opacity(appeared ? 1 : 0)
                .modifier(CardShake(travel: refusals))
        }
        .onAppear {
            wikiReadiness = WikiReadiness.snapshot(for: thread.book)
            withAnimation(reduceMotion ? .default : .smooth(duration: 0.28)) {
                appeared = true
            }
            // A thread reopened from the record is ALREADY `.idle` — `begin()`
            // no-ops once messages exist — so the onChange below never fires
            // for it and the cursor never landed in the field. Focusing here
            // is what the sibling cards (NoteComposer, RetentionModal) do, and
            // it also spares a fresh thread waiting on its answer to get one.
            composerFocused = true
            if controller.phase == .thinking { thinkingSince = .now }
        }
        .onChange(of: controller.phase) {
            // Still wanted after the answer lands: the reader's focus goes
            // wherever the send button took it, and the next follow-up should
            // not need a click to start.
            if controller.phase == .idle { composerFocused = true }
            thinkingSince = controller.phase == .thinking ? .now : nil
        }
    }

    /// The scrim closes the panel only when there is nothing to lose. One
    /// stray click on the dimmed page used to discard a half-typed follow-up
    /// or abandon an answer already on its way, with no confirm and nothing
    /// kept. Escape remains the deliberate discard.
    private func dismissFromScrim() {
        guard !draft.hasTypedContent, controller.phase != .thinking else {
            refuse()
            return
        }
        onClose()
    }

    /// The card's "no". Doing literally nothing would read as a dead click.
    private func refuse() {
        guard !reduceMotion else { return }
        withAnimation(.easeInOut(duration: 0.3)) { refusals += 1 }
    }

    // MARK: Panel

    private func panel(savedTexts: Set<String>) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            header
                .padding(.horizontal, 22)
                .padding(.top, 20)
                .padding(.bottom, 15)
            hairline
            transcript(savedTexts: savedTexts)
            hairline
            composer
                .padding(14)
        }
        .frame(maxWidth: 580)
        .frame(maxHeight: 620)
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(ReadingPalette.paperGlow(scheme))
                .shadow(
                    color: .black.opacity(scheme == .dark ? 0.5 : 0.2),
                    radius: 32, y: 14
                )
        )
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .strokeBorder(ReadingPalette.brand(scheme).opacity(0.22))
        )
    }

    private var hairline: some View {
        Rectangle()
            .fill(ReadingPalette.brand(scheme).opacity(0.13))
            .frame(height: 1)
    }

    private var header: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 7) {
                Text(thread.kind == "define" ? "DEFINE" : "EXPLAIN")
                    .font(.system(size: 11, weight: .semibold))
                    .tracking(3.2)
                    .foregroundStyle(ReadingPalette.brand(scheme))
                Text("“\(thread.selectedText)”")
                    .font(.system(size: 16, weight: .medium, design: .serif))
                    .italic()
                    .foregroundStyle(ReadingPalette.ink(scheme))
                    .lineLimit(3)
                // Ticket 31: lives in the header, above the hairline, so it
                // reads as a property of the panel rather than a message in
                // the conversation — and a follow-up doesn't repeat it.
                if let wikiReadiness {
                    WikiReadinessCaption(readiness: wikiReadiness)
                        .padding(.top, 1)
                }
            }
            Spacer(minLength: 12)
            Button(action: onClose) {
                Image(systemName: "xmark")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
                    .frame(width: 27, height: 27)
                    .background(.ultraThinMaterial, in: Circle())
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .keyboardShortcut(.cancelAction)
            .help("Back to reading")
        }
    }

    // MARK: Transcript

    private func transcript(savedTexts: Set<String>) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    ForEach(controller.sortedMessages) { message in
                        messageView(message, savedTexts: savedTexts)
                    }
                    if controller.phase == .thinking {
                        thinkingView
                            .transition(.opacity)
                    }
                    if case .failed(let message) = controller.phase {
                        failureView(message)
                            .transition(.opacity)
                    }
                    Color.clear.frame(height: 1).id("bottom")
                }
                .padding(.horizontal, 22)
                .padding(.vertical, 18)
                .frame(maxWidth: .infinity, alignment: .leading)
                .animation(.smooth(duration: 0.25), value: controller.phase)
            }
            .onChange(of: controller.sortedMessages.count) {
                withAnimation(.smooth(duration: 0.25)) {
                    proxy.scrollTo("bottom", anchor: .bottom)
                }
            }
            .onChange(of: controller.phase) {
                withAnimation(.smooth(duration: 0.25)) {
                    proxy.scrollTo("bottom", anchor: .bottom)
                }
            }
        }
    }

    @ViewBuilder
    private func messageView(_ message: ThreadMessage, savedTexts: Set<String>) -> some View {
        if message.role == "user" {
            // Follow-up question: a quiet aside with a thin amber bar.
            HStack(alignment: .top, spacing: 10) {
                RoundedRectangle(cornerRadius: 1)
                    .fill(ReadingPalette.brand(scheme).opacity(0.8))
                    .frame(width: 2)
                Text(message.text)
                    .font(.system(size: 13, weight: .semibold, design: .serif))
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
                    .textSelection(.enabled)
            }
            .padding(.top, 4)
        } else {
            // Answer: the same reading serif the page uses, a size down.
            VStack(alignment: .leading, spacing: 8) {
                Text(message.text)
                    .font(.system(size: 15.5, design: .serif))
                    .lineSpacing(4.5)
                    .foregroundStyle(ReadingPalette.ink(scheme))
                    .textSelection(.enabled)
                if controller.persists, thread.book != nil {
                    saveToNotesButton(message, savedTexts: savedTexts)
                }
            }
        }
    }

    // MARK: Save to notes (ticket 10)

    /// Every answer already saved as a note FROM THIS PASSAGE, hashed once (see
    /// `body`). Filtering by source and anchor here means the membership test
    /// downstream is a single string lookup instead of a scan.
    private var savedAnswerTexts: Set<String> {
        guard let notes = thread.book?.notes else { return [] }
        return Set(
            notes.lazy
                .filter { $0.source == "thread" && $0.anchoredText == thread.selectedText }
                .map(\.text)
        )
    }

    private func isSaved(_ message: ThreadMessage, savedTexts: Set<String>) -> Bool {
        // Content match catches notes saved in an earlier presentation.
        savedInSession.contains(message.persistentModelID) || savedTexts.contains(message.text)
    }

    /// A whisper under the answer: bookmark + "Save to notes" in tertiary
    /// ink, turning amber "Saved" once the note exists. The note anchors to
    /// the thread's stored selection, so it underlines the same passage.
    @ViewBuilder
    private func saveToNotesButton(_ message: ThreadMessage, savedTexts: Set<String>) -> some View {
        let saved = isSaved(message, savedTexts: savedTexts)
        Button {
            guard !saved else { return }
            saveToNotes(message)
        } label: {
            HStack(spacing: 4) {
                Image(systemName: saved ? "bookmark.fill" : "bookmark")
                    .font(.system(size: 9, weight: .semibold))
                Text(saved ? "Saved to notes" : "Save to notes")
                    .font(.system(size: 11, weight: .semibold, design: .serif))
            }
            .foregroundStyle(saved
                ? AnyShapeStyle(ReadingPalette.brand(scheme))
                : AnyShapeStyle(.tertiary))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(saved)
        .help(saved ? "Saved to this book's notes" : "Anchor this answer to the passage as a note")
        .animation(.smooth(duration: 0.2), value: saved)
    }

    private func saveToNotes(_ message: ThreadMessage) {
        guard let book = thread.book else { return }
        let note = Note(
            anchoredText: thread.selectedText,
            chapterIndex: thread.chapterIndex,
            sectionIndex: thread.sectionIndex,
            wordIndex: thread.wordIndex,
            wordLength: thread.selectedText
                .split(whereSeparator: \.isWhitespace).count,
            source: "thread",
            text: message.text
        )
        modelContext.insert(note)
        note.book = book
        savedInSession.insert(message.persistentModelID)
    }

    private var thinkingView: some View {
        HStack(spacing: 10) {
            ThinkingDots(reduceMotion: reduceMotion, scheme: scheme)
            ThinkingLabel(
                label: thread.book?.wikiID != nil
                    ? "Consulting the book’s notes…"
                    : "Thinking…",
                since: thinkingSince
            )
            // The wait is now escapable without escaping the panel: Stop drops
            // the reply and hands the field back, where closing the modal used
            // to be the only way out of three dots that could pulse for the
            // whole timeout. Deliberately the quietest thing on the card — it
            // is an exit, not an invitation.
            Button("Stop", action: stopThinking)
                .buttonStyle(.plain)
                .font(.system(size: 11, weight: .semibold, design: .serif))
                .foregroundStyle(.tertiary)
                .help("Stop waiting for this answer")
        }
        .padding(.top, controller.sortedMessages.isEmpty ? 2 : 6)
    }

    private func stopThinking() {
        controller.cancel()
        composerFocused = true
    }

    private func failureView(_ message: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 7) {
                Image(systemName: "exclamationmark.circle")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
                Text("Couldn’t reach Claude")
                    .font(.system(size: 13, weight: .semibold, design: .serif))
                    .foregroundStyle(ReadingPalette.ink(scheme))
            }
            ClaudeFailureBody(failure: ClaudeFailure(rendered: message))
            HStack(spacing: 8) {
                if ClaudeService.shared.isAvailable {
                    Button(action: controller.retry) {
                        Text("Try Again")
                            .font(.system(size: 12, weight: .semibold, design: .serif))
                            .foregroundStyle(ReadingPalette.brand(scheme))
                            .padding(.horizontal, 13)
                            .frame(height: 28)
                            .background(.ultraThinMaterial, in: Capsule())
                            .overlay(Capsule().strokeBorder(
                                ReadingPalette.brand(scheme).opacity(0.3)
                            ))
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                } else {
                    // The one case where "Try Again" would lie: without the CLI
                    // every retry fails identically. The reader gets the errand
                    // instead — a command they can paste into Terminal, since
                    // they certainly can't select it out of this card.
                    ClaudeInstallButton()
                }
            }
        }
        .padding(.top, 4)
    }

    // MARK: Composer

    private var canSend: Bool {
        !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && controller.phase != .thinking
    }

    private var composer: some View {
        HStack(alignment: .bottom, spacing: 8) {
            // No `.onSubmit`: the field is `axis: .vertical` and grows to four
            // lines, so plain Return has to be a newline or a follow-up can
            // only ever be one sentence long. ⌘↵ sends, and the hint below
            // says so — this panel had no submit hint at all.
            TextField("Ask a follow-up…", text: $draft, axis: .vertical)
                .textFieldStyle(.plain)
                .font(.system(size: 13.5, design: .serif))
                .foregroundStyle(ReadingPalette.ink(scheme))
                .lineLimit(1...4)
                .focused($composerFocused)
            if canSend {
                Text("⌘↵")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(.tertiary)
                    .padding(.bottom, 4)
                    .transition(.opacity)
            }
            Button(action: sendDraft) {
                Image(systemName: "arrow.up.circle.fill")
                    .font(.system(size: 21))
                    .foregroundStyle(
                        canSend
                            ? AnyShapeStyle(ReadingPalette.brand(scheme))
                            : AnyShapeStyle(.quaternary)
                    )
            }
            .buttonStyle(.plain)
            .disabled(!canSend)
            .keyboardShortcut(.return, modifiers: .command)
            .help("Send follow-up (⌘↵)")
        }
        .animation(.smooth(duration: 0.15), value: canSend)
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .background(
            RoundedRectangle(cornerRadius: 13, style: .continuous)
                .fill(.ultraThinMaterial)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 13, style: .continuous)
                .strokeBorder(ReadingPalette.brand(scheme).opacity(0.16))
        )
    }

    private func sendDraft() {
        guard canSend else { return }
        let text = draft
        draft = ""
        controller.sendFollowUp(text)
    }
}

// MARK: - Shared parchment-card pieces
//
// Three cards can be kept waiting by Claude and three can be failed by it —
// this panel, the retention check-in, and the quiz inside it. They are
// deliberately not one view (their chrome and their copy differ), but the
// parts where a reader is being TOLD SOMETHING have to say it identically:
// the same waiting line, the same "Details" meaning the same thing, the same
// errand when the CLI is missing. These live here, with the first card that
// needed them.

/// The waiting line. Under `showElapsedAfter` it is just the label — a counter
/// on a call that answers in two seconds would only teach the reader to watch
/// a clock. Past it the silence has started to read as a hang, and a number
/// that moves is the difference between "working" and "stuck". Monospaced
/// digits so the line doesn't twitch as it ticks.
struct ThinkingLabel: View {
    @Environment(\.colorScheme) private var scheme

    let label: String
    /// Nil while nothing is in flight (or before the wait's start was
    /// observed) — the line then simply never counts.
    let since: Date?

    static let showElapsedAfter: TimeInterval = 8

    var body: some View {
        if let since {
            TimelineView(.periodic(from: since, by: 1)) { context in
                line(elapsed: context.date.timeIntervalSince(since))
            }
        } else {
            line(elapsed: 0)
        }
    }

    private func line(elapsed: TimeInterval) -> some View {
        HStack(spacing: 5) {
            Text(label)
            if elapsed >= Self.showElapsedAfter {
                Text("\(Int(elapsed))s")
                    .monospacedDigit()
            }
        }
        .font(.system(size: 12, design: .serif))
        .italic()
        .foregroundStyle(ReadingPalette.inkFaded(scheme))
    }
}

/// The three-dot pulse, shared by every card that waits on Claude.
struct ThinkingDots: View {
    let reduceMotion: Bool
    let scheme: ColorScheme

    var body: some View {
        if reduceMotion {
            Image(systemName: "ellipsis")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(ReadingPalette.brand(scheme))
        } else {
            PhaseAnimator([0, 1, 2]) { phase in
                HStack(spacing: 4) {
                    ForEach(0..<3, id: \.self) { i in
                        Circle()
                            .fill(ReadingPalette.brand(scheme))
                            .frame(width: 5, height: 5)
                            .opacity(phase == i ? 1 : 0.35)
                            .offset(y: phase == i ? -2 : 0)
                    }
                }
            } animation: { _ in .easeInOut(duration: 0.32) }
        }
    }
}

/// A failure, told twice: one plain sentence in the card's own register, and
/// the technical string folded away underneath it. These cards used to print
/// `ClaudeError.errorDescription` whole, which meant up to 300 characters of
/// shell stderr landing in a surface whose entire stated intent is calm. The
/// detail is not thrown away — someone has to be able to file the bug — it is
/// just no longer the first thing the reader reads.
struct ClaudeFailureBody: View {
    @Environment(\.colorScheme) private var scheme

    let failure: ClaudeFailure

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(failure.summary)
                .font(.system(size: 12.5, design: .serif))
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            if let detail = failure.detail {
                DisclosureGroup("Details") {
                    Text(detail)
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, 5)
                }
                .font(.system(size: 11, weight: .semibold, design: .serif))
                .foregroundStyle(.tertiary)
                .tint(ReadingPalette.inkFaded(scheme))
            }
        }
    }
}

/// The way out of the one failure a retry can't fix. Works whether or not the
/// CLI is there — that is the entire point — and confirms itself in place
/// rather than opening anything.
struct ClaudeInstallButton: View {
    @Environment(\.colorScheme) private var scheme

    @State private var copied = false

    var body: some View {
        Button {
            Pasteboard.write(ClaudeService.installCommand)
            withAnimation(.smooth(duration: 0.2)) { copied = true }
        } label: {
            HStack(spacing: 5) {
                Image(systemName: copied ? "checkmark" : "doc.on.doc")
                    .font(.system(size: 9, weight: .semibold))
                Text(copied ? "Copied" : "Copy Install Command")
                    .font(.system(size: 12, weight: .semibold, design: .serif))
            }
            .foregroundStyle(ReadingPalette.brand(scheme))
            .padding(.horizontal, 13)
            .frame(height: 28)
            .background(.ultraThinMaterial, in: Capsule())
            .overlay(Capsule().strokeBorder(
                ReadingPalette.brand(scheme).opacity(0.3)
            ))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .help(ClaudeService.installCommand)
    }
}

/// The card's "no" to a click that would have destroyed something: three small
/// swings, no state changed. A refused dismissal that did nothing visible at
/// all would read as a broken click and get clicked again, harder.
struct CardShake: GeometryEffect {
    var travel: CGFloat

    var animatableData: CGFloat {
        get { travel }
        set { travel = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(
            CGAffineTransform(translationX: 7 * sin(travel * .pi * 3), y: 0)
        )
    }
}

extension String {
    /// "There is something in the field" — whitespace is not something.
    var hasTypedContent: Bool {
        !trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}
