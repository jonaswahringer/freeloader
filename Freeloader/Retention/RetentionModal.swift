import SwiftUI

// Retention check-in modal (ticket 09).
//
// 0.5s: the cursor rests on a section's last word and a small parchment card
// floats up — an amber QUICK CHECK-IN kicker, one warm question in serif, one
// quiet field. User: a reader mid-flow being offered a ten-second chance to
// say what stuck before moving on. Emotional intent: KIND — this is a
// check-in, not a quiz; skipping is one keystroke and nothing about it can
// feel like failing.
//
// Anatomy mirrors the app's parchment-card family (NoteComposer / ResumeModal
// / DiscussionModal): scrim + tap-to-dismiss, amber tracked kicker, serif
// body, hairline dividers, plain-button amber-capsule primary. Four phases
// (RetentionController.Phase): composing → grading (three-dot thinking
// pulse) → feedback (verdict + encouragement) or failed (kind error + retry).
//
// Exits: Esc / scrim-tap / the quiet secondary in ANY phase call `onClose` —
// the modal never touches `heldBoundary`, `cursor` or the scroll, so closing
// leaves the page paused on the boundary and the next play resumes past it
// like a nudged hold. "Keep Reading" on the feedback card calls
// `onKeepReading`, which closes AND resumes playback in one beat.

struct RetentionModal: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let controller: RetentionController
    /// Skip in any phase: close, stay paused on the held boundary.
    let onClose: () -> Void
    /// Feedback accepted: close and resume playback past the boundary.
    let onKeepReading: () -> Void

    @State private var answer = ""
    @State private var appeared = false
    @FocusState private var fieldFocused: Bool

    var body: some View {
        ZStack {
            ReadingPalette.scrim(scheme)
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture(perform: onClose)
                .opacity(appeared ? 1 : 0)

            card
                .padding(28)
                .scaleEffect(appeared ? 1 : 0.965, anchor: .center)
                .opacity(appeared ? 1 : 0)
        }
        .onAppear {
            withAnimation(reduceMotion ? .default : .smooth(duration: 0.25)) {
                appeared = true
            }
            fieldFocused = true
        }
    }

    // MARK: Card

    private var card: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Ticket 40: once the quiz is open it OWNS the card. Same modal,
            // same scrim, same held boundary underneath — the reader took a
            // different door out of the same room, not a second interruption.
            if let quiz = controller.quiz {
                QuizCard(quiz: quiz, onClose: onClose, onKeepReading: onKeepReading)
                    .transition(.opacity)
            } else {
                switch controller.phase {
                case .composing:
                    composing.transition(.opacity)
                case .grading:
                    grading.transition(.opacity)
                case .feedback(let verdict, let feedback):
                    feedbackView(verdict, feedback).transition(.opacity)
                case .failed(let message):
                    failureView(message).transition(.opacity)
                }
            }
        }
        // Three questions with options do not fit the check-in's 460 —
        // the quiz widens the same card rather than opening a different one.
        .frame(maxWidth: controller.quiz == nil ? 460 : 560)
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(ReadingPalette.paperGlow(scheme))
                .shadow(
                    color: .black.opacity(scheme == .dark ? 0.5 : 0.2),
                    radius: 28, y: 12
                )
        )
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .strokeBorder(ReadingPalette.brand(scheme).opacity(0.22))
        )
        .animation(
            reduceMotion ? .default : .smooth(duration: 0.25),
            value: controller.phase
        )
        .animation(
            reduceMotion ? .default : .smooth(duration: 0.25),
            value: controller.quiz == nil
        )
    }

    /// The second door, offered at both beats (ticket 40). Deliberately a
    /// QUIET button in both places: the written answer stays the primary,
    /// because the stated risk of this whole ticket is that the easy path
    /// sitting one click from the hard path cannibalises free recall. If the
    /// walkthrough shows the reader always quizzing and never writing, the
    /// thing to pull is the *composing-phase* entry, not the quiz.
    @ViewBuilder
    private var quizMeButton: some View {
        if controller.canOfferQuiz {
            quietButton("Quiz me", action: controller.startQuiz)
                .help("Three quick questions instead — nothing to write")
        }
    }

    // MARK: Composing (question + answer field)

    private var questionLine: String {
        controller.isChapterEnd
            ? "End of the chapter — what stuck with you?"
            : "What stuck with you from this section?"
    }

    private var composing: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 8) {
                kicker("QUICK CHECK-IN")
                Text(questionLine)
                    .font(.system(size: 16, weight: .medium, design: .serif))
                    .foregroundStyle(ReadingPalette.ink(scheme))
                Text("A sentence or two, your own words — no pressure.")
                    .font(.system(size: 12.5, design: .serif))
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 16)

            hairline

            TextField("It seemed to be about…", text: $answer, axis: .vertical)
                .textFieldStyle(.plain)
                .font(.system(size: 13.5, design: .serif))
                .foregroundStyle(ReadingPalette.ink(scheme))
                .lineLimit(2...6)
                .focused($fieldFocused)
                .onSubmit(submit)
                .padding(.horizontal, 22)
                .padding(.vertical, 14)

            HStack {
                quietButton("Not now", action: onClose)
                    .keyboardShortcut(.cancelAction)
                    .help("Skip this one — the page stays right here")
                quizMeButton
                Spacer()
                primaryButton("Check me", action: submit)
                    .keyboardShortcut(.defaultAction)
                    .help("Have the answer checked against the book (Return)")
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 14)
        }
    }

    /// An empty answer is a skip, exactly like "Not now" — never a graded
    /// blank.
    private func submit() {
        let trimmed = answer.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            onClose()
            return
        }
        controller.submit(trimmed)
    }

    // MARK: Grading (thinking pulse)

    private var grading: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 8) {
                kicker("QUICK CHECK-IN")
                Text("“\(answer.trimmingCharacters(in: .whitespacesAndNewlines))”")
                    .font(.system(size: 14, weight: .medium, design: .serif))
                    .italic()
                    .foregroundStyle(ReadingPalette.ink(scheme))
                    .lineLimit(3)
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 16)

            hairline

            HStack(spacing: 10) {
                thinkingDots
                Text(controller.hasWiki
                     ? "Checking with the book’s notes…"
                     : "Reading it back…")
                    .font(.system(size: 12, design: .serif))
                    .italic()
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
            }
            .padding(.horizontal, 22)
            .padding(.vertical, 18)

            HStack {
                quietButton("Not now", action: onClose)
                    .keyboardShortcut(.cancelAction)
                    .help("Never mind — back to the page")
                Spacer()
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 14)
        }
    }

    private var thinkingDots: some View {
        Group {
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

    // MARK: Feedback (verdict + encouragement)

    private func feedbackView(_ verdict: RetentionVerdict, _ feedback: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 10) {
                // The verdict IS the kicker — the treatment stays typographic
                // (no icons, no color-coding shame): "revisit" softens to the
                // faded ink instead of amber, so even its color is gentle.
                kicker(
                    verdict.label.uppercased(),
                    color: verdict == .revisit
                        ? ReadingPalette.inkFaded(scheme)
                        : ReadingPalette.brand(scheme)
                )
                Text(feedback)
                    .font(.system(size: 15, design: .serif))
                    .lineSpacing(4.5)
                    .foregroundStyle(ReadingPalette.ink(scheme))
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
                // Ticket 31: with the verdict, not with the question — this
                // is where an undeserved "revisit" lands, and a caveat at
                // compose time would only be an excuse to skip.
                if let readiness = controller.wikiReadiness {
                    WikiReadinessCaption(readiness: readiness, role: .grading)
                        .padding(.top, 2)
                }
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 18)

            hairline

            HStack {
                quietButton("Stay here", action: onClose)
                    .keyboardShortcut(.cancelAction)
                    .help("Close and stay paused — glance back at the section")
                quizMeButton
                Spacer()
                primaryButton("Keep Reading", action: onKeepReading)
                    .keyboardShortcut(.defaultAction)
                    .help("Back to the page, reading on (Return)")
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
        }
    }

    // MARK: Failed (kind error + retry)

    private func failureView(_ message: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 10) {
                kicker("QUICK CHECK-IN")
                HStack(spacing: 7) {
                    Image(systemName: "exclamationmark.circle")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(.secondary)
                    Text("Couldn’t reach Claude — your answer is safe")
                        .font(.system(size: 13, weight: .semibold, design: .serif))
                        .foregroundStyle(ReadingPalette.ink(scheme))
                }
                Text(message)
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 18)

            hairline

            HStack {
                quietButton("Skip for now", action: onClose)
                    .keyboardShortcut(.cancelAction)
                    .help("No harm done — back to the page")
                Spacer()
                if ClaudeService.shared.isAvailable {
                    primaryButton("Try Again", action: controller.retry)
                        .keyboardShortcut(.defaultAction)
                        .help("Send the same answer again")
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 14)
        }
    }

    // MARK: Shared pieces

    private func kicker(_ text: String, color: Color? = nil) -> some View {
        Text(text)
            .font(.system(size: 11, weight: .semibold))
            .tracking(3.2)
            .foregroundStyle(color ?? ReadingPalette.brand(scheme))
    }

    private var hairline: some View {
        Rectangle()
            .fill(ReadingPalette.brand(scheme).opacity(0.13))
            .frame(height: 1)
    }

    private func quietButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: .semibold, design: .serif))
                .foregroundStyle(ReadingPalette.inkFaded(scheme))
                .padding(.horizontal, 12)
                .frame(height: 32)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func primaryButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12.5, weight: .semibold, design: .serif))
                .foregroundStyle(ReadingPalette.brand(scheme))
                .padding(.horizontal, 16)
                .frame(height: 34)
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(Capsule().strokeBorder(
                    ReadingPalette.brand(scheme).opacity(0.35)
                ))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}
