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

    /// When the current generation started, so a long wait counts itself
    /// instead of pulsing silently (`ThinkingLabel`).
    @State private var generatingSince: Date?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            switch quiz.phase {
            case .generating: generating
            case .taking: taking
            case .scored(let verdict, let marks): scored(verdict, marks)
            case .failed(let message): failure(message)
            case .exhausted: exhausted
            }
        }
        .animation(
            reduceMotion ? .default : .smooth(duration: 0.25), value: quiz.phase
        )
        .onAppear { if quiz.phase == .generating { generatingSince = .now } }
        .onChange(of: quiz.phase) {
            generatingSince = quiz.phase == .generating ? .now : nil
        }
    }

    // MARK: Generating

    private var generating: some View {
        VStack(alignment: .leading, spacing: 0) {
            header("QUICK QUIZ", trailing: nil)
            hairline
            HStack(spacing: 10) {
                ThinkingDots(reduceMotion: reduceMotion, scheme: scheme)
                ThinkingLabel(label: "Writing three questions…", since: generatingSince)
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
        let points = marks.reduce(0) { $0 + $1.points }
        let maxPoints = marks.count * QuizMark.maxPoints
        let fraction = maxPoints > 0 ? Double(points) / Double(maxPoints) : 0
        let wantsRetry = fraction < 0.75 && quiz.canRegenerate
        return VStack(alignment: .leading, spacing: 0) {
            header(
                QuizController.headline(forFraction: fraction).uppercased(),
                trailing: "\(points) / \(maxPoints)",
                color: fraction < 0.75
                    ? ReadingPalette.inkFaded(scheme)
                    : ReadingPalette.brand(scheme)
            )
            hairline
            questionList(marks: marks)
            footer {
                quietButton("Stay here", action: onClose)
                    .keyboardShortcut(.cancelAction)
                if quiz.canRegenerate && !wantsRetry {
                    quietButton("Different questions", action: quiz.generate)
                        .help("Another set — \(quiz.setsRemaining) left for this section")
                }
                Spacer()
                if wantsRetry {
                    quietButton("Keep Reading", action: onKeepReading)
                    primaryButton("Try Another Set", action: quiz.generate)
                        .keyboardShortcut(.defaultAction)
                        .help("Another set — \(quiz.setsRemaining) left for this section")
                } else {
                    primaryButton("Keep Reading", action: onKeepReading)
                        .keyboardShortcut(.defaultAction)
                }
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
                ClaudeFailureBody(failure: ClaudeFailure(rendered: message))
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
                } else if !ClaudeService.shared.isAvailable {
                    ClaudeInstallButton()
                }
            }
        }
    }

    // MARK: Out of sets
    //
    // A budget, not a breakage — so it gets the card's warm register and no
    // alert glyph. The only thing that has happened here is that the reader
    // practised this section five times.

    private var exhausted: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 10) {
                kicker("QUICK QUIZ")
                Text("That’s all \(QuizTunables.maxSetsPerSection) sets for this section")
                    .font(.system(size: 14, weight: .semibold, design: .serif))
                    .foregroundStyle(ReadingPalette.ink(scheme))
                Text("You’ve been through this one thoroughly. The next section gets a fresh set.")
                    .font(.system(size: 12.5, design: .serif))
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 18)
            hairline
            footer {
                quietButton("Stay here", action: onClose)
                    .keyboardShortcut(.cancelAction)
                Spacer()
                primaryButton("Keep Reading", action: onKeepReading)
                    .keyboardShortcut(.defaultAction)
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
                if marks == nil, questions.contains(where: { $0.correct.count > 1 }) {
                    // Said ONCE for the set, not per question. The rubric
                    // guarantees at least one multi-answer question in every
                    // set, so this sentence tells the reader nothing they
                    // couldn't already assume — whereas hanging it under the
                    // question that happens to have two answers would hand
                    // away exactly the thing the multi-select is there to
                    // prevent (answering by elimination).
                    Text("Choose all that apply — some questions have more than one answer.")
                        .font(.system(size: 11.5, design: .serif))
                        .italic()
                        .foregroundStyle(ReadingPalette.inkFaded(scheme))
                        .fixedSize(horizontal: false, vertical: true)
                }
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
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(question.prompt)
                    .font(.system(size: 14, weight: .medium, design: .serif))
                    .foregroundStyle(ReadingPalette.ink(scheme))
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                if let mark {
                    Text("\(mark.points)/\(QuizMark.maxPoints)")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(
                            mark.points == 0
                                ? missTint.opacity(0.9)
                                : mark.isPerfect ? correctTint : ReadingPalette.brand(scheme)
                        )
                }
            }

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

    /// One option. Before scoring it is simply picked or not. After, the two
    /// facts a reader has to separate — "what I clicked" and "what was right"
    /// — each get their own channel: correctness colours the row (green fill
    /// for the key, muted red for a wrong pick), and the reader's own clicks
    /// carry an explicit "Your pick" tag so neither has to be inferred from
    /// the glyph alone.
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
                if revealed, let label = revealTag(picked: picked, isCorrect: isCorrect == true) {
                    Text(label)
                        .font(.system(size: 10, weight: .semibold))
                        .tracking(0.6)
                        .foregroundStyle(
                            isCorrect == true
                                ? correctTint
                                : missTint.opacity(0.9)
                        )
                        .padding(.leading, 6)
                }
            }
            .padding(.vertical, 5)
            .padding(.horizontal, 10)
            .background(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(rowFill(picked: picked, isCorrect: isCorrect))
            )
            .overlay(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .strokeBorder(rowBorder(picked: picked, isCorrect: isCorrect))
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(revealed)
    }

    /// The trailing tag after scoring. Silent for un-picked wrong options —
    /// they need no story.
    private func revealTag(picked: Bool, isCorrect: Bool) -> String? {
        switch (picked, isCorrect) {
        case (true, true): "YOUR PICK ✓"
        case (true, false): "YOUR PICK"
        case (false, true): "CORRECT ANSWER"
        case (false, false): nil
        }
    }

    private func rowFill(picked: Bool, isCorrect: Bool?) -> Color {
        guard let isCorrect else {
            return ReadingPalette.brand(scheme).opacity(picked ? 0.10 : 0)
        }
        if isCorrect { return correctTint.opacity(scheme == .dark ? 0.14 : 0.10) }
        return picked ? missTint.opacity(scheme == .dark ? 0.12 : 0.08) : .clear
    }

    private func rowBorder(picked: Bool, isCorrect: Bool?) -> Color {
        guard let isCorrect else { return .clear }
        if isCorrect { return correctTint.opacity(0.4) }
        return picked ? missTint.opacity(0.35) : .clear
    }

    /// Semantic inks for the scored state, tuned to sit on the parchment
    /// rather than shout over it.
    private var correctTint: Color {
        scheme == .dark
            ? Color(hue: 0.34, saturation: 0.50, brightness: 0.62)
            : Color(hue: 0.36, saturation: 0.60, brightness: 0.42)
    }

    private var missTint: Color {
        scheme == .dark
            ? Color(hue: 0.02, saturation: 0.55, brightness: 0.70)
            : Color(hue: 0.02, saturation: 0.62, brightness: 0.55)
    }

    /// SQUARES, not circles. Every question here is a genuine set toggle with
    /// partial credit (`QuizController.toggle` / `credit`), and a radio button
    /// is a promise that picking a second option will unpick the first — so
    /// the round glyphs were quietly telling readers to under-pick a question
    /// whose whole point is that they shouldn't.
    private func glyph(picked: Bool, isCorrect: Bool?) -> String {
        guard let isCorrect else {
            return picked ? "checkmark.square.fill" : "square"
        }
        if isCorrect { return picked ? "checkmark.square.fill" : "checkmark.square" }
        return picked ? "xmark.square.fill" : "square"
    }

    private func tint(picked: Bool, isCorrect: Bool?) -> Color {
        guard let isCorrect else {
            return picked
                ? ReadingPalette.brand(scheme)
                : ReadingPalette.inkFaded(scheme).opacity(0.5)
        }
        if isCorrect { return correctTint }
        return picked ? missTint : ReadingPalette.inkFaded(scheme).opacity(0.4)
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
