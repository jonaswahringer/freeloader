import SwiftUI

// The quiz surface (ticket 40) — rendered INSIDE the retention modal's card,
// never as a second overlay (see QuizController for why that matters).
//
// 0.5s: the same parchment card the check-in used, one notch wider, now
// holding three questions with tappable options. User: a reader who did not
// want to write a paragraph but is willing to think for thirty seconds.
// Emotional intent: LIGHT — this is the easy door, and it has to feel like
// one; nothing here may read as an exam paper.
//
// The set is answered as ONE act: all three questions, then Score. Revealing
// each answer as it is picked would let the first question teach the second,
// and would make the card jump under the reader's cursor. On scoring, every
// question reveals at once — the reader's picks marked, the key shown, and one
// line saying why.

struct QuizCard: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let quiz: QuizController
    /// Close the whole modal, staying paused on the boundary.
    let onClose: () -> Void
    /// Close and read on — the quiz's equivalent of "Keep Reading".
    let onKeepReading: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            switch quiz.phase {
            case .generating: generating
            case .taking: taking
            case .scored(let verdict, let marks): scored(verdict, marks)
            case .failed(let message): failure(message)
            }
        }
        .animation(
            reduceMotion ? .default : .smooth(duration: 0.25), value: quiz.phase
        )
    }

    // MARK: Generating

    private var generating: some View {
        VStack(alignment: .leading, spacing: 0) {
            header("QUICK QUIZ", trailing: nil)
            hairline
            HStack(spacing: 10) {
                QuizThinkingDots(reduceMotion: reduceMotion, scheme: scheme)
                Text("Writing three questions…")
                    .font(.system(size: 12, design: .serif))
                    .italic()
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
            }
            .padding(.horizontal, 22)
            .padding(.vertical, 18)
            footer {
                quietButton("Not now", action: onClose)
                    .keyboardShortcut(.cancelAction)
                Spacer()
            }
        }
    }

    // MARK: Taking

    private var taking: some View {
        VStack(alignment: .leading, spacing: 0) {
            header("QUICK QUIZ", trailing: setCounter)
            hairline
            questionList(marks: nil)
            footer {
                quietButton("Not now", action: onClose)
                    .keyboardShortcut(.cancelAction)
                Spacer()
                primaryButton("Score it", action: quiz.submit)
                    .keyboardShortcut(.defaultAction)
                    .disabled(!quiz.canSubmit)
                    .opacity(quiz.canSubmit ? 1 : 0.4)
                    .help(quiz.canSubmit
                          ? "Check the answers (Return)"
                          : "Pick at least one option for each question")
            }
        }
    }

    // MARK: Scored

    private func scored(_ verdict: RetentionVerdict, _ marks: [QuizMark]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            // The verdict IS the header, in ticket 09's words — no percentage,
            // no "2 of 3". A score out of three would be the only number the
            // reading surface has ever shown anyone.
            header(
                verdict.label.uppercased(),
                trailing: setCounter,
                color: verdict == .revisit
                    ? ReadingPalette.inkFaded(scheme)
                    : ReadingPalette.brand(scheme)
            )
            hairline
            questionList(marks: marks)
            footer {
                quietButton("Stay here", action: onClose)
                    .keyboardShortcut(.cancelAction)
                if quiz.canRegenerate {
                    quietButton("Different questions", action: quiz.generate)
                        .help("Another set — \(quiz.setsRemaining) left for this section")
                }
                Spacer()
                primaryButton("Keep Reading", action: onKeepReading)
                    .keyboardShortcut(.defaultAction)
            }
        }
    }

    // MARK: Failed

    private func failure(_ message: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 10) {
                kicker("QUICK QUIZ")
                HStack(spacing: 7) {
                    Image(systemName: "exclamationmark.circle")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(.secondary)
                    Text("Couldn’t write the questions")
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
            footer {
                quietButton("Back to the page", action: onClose)
                    .keyboardShortcut(.cancelAction)
                Spacer()
                if quiz.canRegenerate {
                    primaryButton("Try Again", action: quiz.generate)
                        .keyboardShortcut(.defaultAction)
                }
            }
        }
    }

    // MARK: Questions

    /// The three questions. `marks` nil while taking, non-nil once scored —
    /// one list, two states, so nothing moves between them but the ink.
    @ViewBuilder
    private func questionList(marks: [QuizMark]?) -> some View {
        let questions = quiz.set?.questions ?? []
        ScrollView(.vertical) {
            VStack(alignment: .leading, spacing: 20) {
                ForEach(Array(questions.enumerated()), id: \.offset) { index, question in
                    questionBlock(index: index, question: question, mark: marks?[index])
                }
            }
            .padding(.horizontal, 22)
            .padding(.vertical, 18)
        }
        .scrollIndicators(.automatic)
        .frame(maxHeight: 380)
    }

    private func questionBlock(
        index: Int, question: QuizQuestion, mark: QuizMark?
    ) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            Text(question.prompt)
                .font(.system(size: 14, weight: .medium, design: .serif))
                .foregroundStyle(ReadingPalette.ink(scheme))
                .fixedSize(horizontal: false, vertical: true)

            ForEach(Array(question.options.enumerated()), id: \.offset) { i, option in
                optionRow(
                    text: option,
                    picked: (quiz.picks[index] ?? []).contains(i),
                    isCorrect: mark == nil ? nil : question.correct.contains(i),
                    revealed: mark != nil
                ) {
                    quiz.toggle(question: index, option: i)
                }
            }

            if mark != nil {
                Text(question.explanation)
                    .font(.system(size: 12, design: .serif))
                    .italic()
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 1)
            }
        }
    }

    /// One option. Before scoring it is simply picked or not. After, the key
    /// is shown in amber and a wrong pick is marked in FADED ink rather than
    /// red — the same refusal to colour-code shame that ticket 09's "revisit"
    /// verdict makes.
    private func optionRow(
        text: String, picked: Bool, isCorrect: Bool?, revealed: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(alignment: .firstTextBaseline, spacing: 9) {
                Image(systemName: glyph(picked: picked, isCorrect: isCorrect))
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(tint(picked: picked, isCorrect: isCorrect))
                    .frame(width: 14)
                Text(text)
                    .font(.system(size: 13, design: .serif))
                    .foregroundStyle(
                        revealed && isCorrect == false && !picked
                            ? ReadingPalette.inkFaded(scheme)
                            : ReadingPalette.ink(scheme)
                    )
                    .fixedSize(horizontal: false, vertical: true)
                    .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .padding(.vertical, 5)
            .padding(.horizontal, 10)
            .background(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(ReadingPalette.brand(scheme).opacity(picked ? 0.10 : 0))
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(revealed)
    }

    private func glyph(picked: Bool, isCorrect: Bool?) -> String {
        guard let isCorrect else {
            return picked ? "checkmark.circle.fill" : "circle"
        }
        if isCorrect { return "checkmark.circle.fill" }
        return picked ? "xmark.circle" : "circle"
    }

    private func tint(picked: Bool, isCorrect: Bool?) -> Color {
        guard let isCorrect else {
            return picked
                ? ReadingPalette.brand(scheme)
                : ReadingPalette.inkFaded(scheme).opacity(0.5)
        }
        if isCorrect { return ReadingPalette.brand(scheme) }
        return ReadingPalette.inkFaded(scheme).opacity(picked ? 0.9 : 0.4)
    }

    // MARK: Chrome

    private var setCounter: String? {
        quiz.ordinal > 0 ? "SET \(quiz.ordinal) OF \(QuizTunables.maxSetsPerSection)" : nil
    }

    private func header(
        _ title: String, trailing: String?, color: Color? = nil
    ) -> some View {
        HStack(alignment: .firstTextBaseline) {
            kicker(title, color: color)
            Spacer()
            if let trailing {
                Text(trailing)
                    .font(.system(size: 10, weight: .semibold))
                    .tracking(2.2)
                    .foregroundStyle(ReadingPalette.inkFaded(scheme).opacity(0.75))
            }
        }
        .padding(.horizontal, 22)
        .padding(.top, 20)
        .padding(.bottom, 14)
    }

    private func footer<Content: View>(
        @ViewBuilder _ content: () -> Content
    ) -> some View {
        HStack(spacing: 2) { content() }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
    }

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

/// The check-in's thinking pulse, lifted so both cards use one animation.
struct QuizThinkingDots: View {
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
