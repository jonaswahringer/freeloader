import SwiftUI

// Resume-reading prompt (ticket 16), ported onto the ticket 13/14 continuous
// scroll column — see the "Port notes" section of the ticket file for what
// changed versus the stale prototype this was first built against.
//
// 0.5s: a small parchment card, same family as the Note composer — an amber
// kicker, the chapter you were in named in serif, a whisper of how far you
// got, two quiet choices. User: someone reopening a book mid-read, deciding
// in one glance whether to dive back in. Emotional intent: CALM, no
// pressure either way — declining doesn't erase anything.

enum ResumeTunables {
    /// Below this many BODY words (synthetic heading stops excluded — see
    /// `LayoutWord.isHeading`) into its chapter, a saved position counts as
    /// "not actually started" — skip the prompt, just land there silently.
    /// Applies in every chapter, not only chapter 0: quitting right after a
    /// chapter switch leaves a position at the top of chapter N, and asking
    /// "continue?" about it is a non-question too. Also reused as the "have they actually started reading
    /// again" line for the decline gate in `ReadingView.persistPosition()`
    /// — the same number answers both "is this basically nothing" and "has
    /// real reading resumed", which keeps the behavior legible.
    static let trivialWordThreshold = 40
    /// Within this many BODY words of the last chapter's end, the book
    /// counts as finished — skip the prompt, land on the saved word as
    /// always ("continue?" doesn't make sense once there's nothing left).
    static let finishedTailThreshold = 20
}

/// Cheap word-count estimate (counts whitespace/newline runs) — fast enough
/// to run synchronously once at book-open even for a very long chapter
/// (single linear scan over unicode scalars, no array allocation). Used only
/// to decide the modal's skip thresholds and its progress hint, never for
/// layout — ChapterLayoutEngine's CoreText measurement is the source of
/// truth for anything that has to be exact.
///
/// Crucially this also has to work BEFORE the saved chapter has built or
/// laid out at all: the book always opens at chapter 0 (see the ticket
/// file), so a saved position in, say, chapter 9 must be summarized without
/// building chapter 9 just to ask "continue?". `approxBodyWordsBefore`
/// below is what makes that estimate line up with the real column's word
/// index space once ticket 17's synthetic heading words are accounted for.
func approxWordCount(_ text: String) -> Int {
    guard !text.isEmpty else { return 0 }
    var count = 1
    for scalar in text.unicodeScalars
    where CharacterSet.whitespacesAndNewlines.contains(scalar) {
        count += 1
    }
    return count
}

/// Total BODY words (headings excluded) in a chapter, estimated from the
/// snapshot's per-section counts — no layout, and since ticket 27 no
/// whole-chapter string join either.
func approxTotalBodyWords(_ sections: [ChapterSource.Section]) -> Int {
    sections.reduce(0) { $0 + $1.wordCount }
}

/// Converts a persisted `wordIndex` — which lives in the LAID-OUT COLUMN's
/// index space (`ChapterLayout.words`, ticket 13/17), not a plain body-word
/// count — into a body-word position, using nothing but raw section text.
///
/// Mirrors exactly the structure `ChapterLayoutEngine.build(_:spec:)` lays
/// down: one synthetic heading word for the chapter title, then per
/// section, if it has a title, one more synthetic heading word, then that
/// section's body words. Walking the same shape here (with an approximate
/// per-section word count instead of CoreText) is what lets `restore()`
/// compare a column-index-space `wordIndex` against `ResumeTunables`'
/// body-word thresholds without waiting for the saved chapter to build.
func approxBodyWordsBefore(_ wordIndex: Int, in sections: [ChapterSource.Section]) -> Int {
    var column = 1 // the chapter-title heading word
    var body = 0
    for section in sections {
        if section.title != nil {
            if wordIndex <= column { return body }
            column += 1
        }
        let words = section.wordCount
        if wordIndex <= column + words {
            return body + max(wordIndex - column, 0)
        }
        column += words
        body += words
    }
    return body
}

/// A saved position that's been judged worth asking about (see
/// `ResumeTunables`) — carries everything the modal needs to show a hint
/// and everything `ReadingView` needs to land the cursor there (the target
/// chapter plus its saved COLUMN word index — already the exact address
/// `scrollToCursor` needs, no section-relative resolution required).
struct ResumePrompt: Equatable {
    let chapterIndex: Int
    let wordIndex: Int
    let chapterTitle: String
    /// 0...1 fraction through the saved chapter (BODY-word estimate).
    let percent: Double
}

struct ResumeModal: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let prompt: ResumePrompt
    let onContinue: () -> Void
    let onDecline: () -> Void

    @State private var appeared = false

    /// Never renders a rounded "0%" or "100%": either one contradicts the
    /// question being asked ("nothing to continue" / "nothing left"), and
    /// both are reachable by rounding alone — 60 words into a 20,000-word
    /// chapter is 0.3%. The genuinely trivial and genuinely finished cases
    /// never reach the modal at all; see `ResumeTunables` and
    /// `ReadingView.restore()`.
    private var hint: String {
        switch Int((prompt.percent * 100).rounded()) {
        case ..<1: "You were just starting this chapter."
        case 100...: "You were at the very end of this chapter."
        case let percent: "You were \(percent)% through this chapter."
        }
    }

    var body: some View {
        ZStack {
            ReadingPalette.scrim(scheme)
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture(perform: onDecline)
                .opacity(appeared ? 1 : 0)

            card
                .padding(28)
                .scaleEffect(appeared ? 1 : 0.965, anchor: .center)
                .opacity(appeared ? 1 : 0)
        }
        .onAppear {
            withAnimation(reduceMotion ? .default : .smooth(duration: 0.28)) {
                appeared = true
            }
        }
    }

    // MARK: Card

    private var card: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 8) {
                Text("CONTINUE READING")
                    .font(.system(size: 11, weight: .semibold))
                    .tracking(3.2)
                    .foregroundStyle(ReadingPalette.brand(scheme))
                Text("“\(prompt.chapterTitle)”")
                    .font(.system(size: 17, weight: .medium, design: .serif))
                    .italic()
                    .foregroundStyle(ReadingPalette.ink(scheme))
                    .lineLimit(2)
                Text(hint)
                    .font(.system(size: 12.5, design: .serif))
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 18)

            Rectangle()
                .fill(ReadingPalette.brand(scheme).opacity(0.13))
                .frame(height: 1)

            HStack {
                Button(action: onDecline) {
                    Text("No, Thanks")
                        .font(.system(size: 12, weight: .semibold, design: .serif))
                        .foregroundStyle(ReadingPalette.inkFaded(scheme))
                        .padding(.horizontal, 12)
                        .frame(height: 32)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .keyboardShortcut(.cancelAction)
                .help("Start from the beginning; your saved place is kept")

                Spacer()

                Button(action: onContinue) {
                    HStack(spacing: 6) {
                        Image(systemName: "arrow.uturn.forward")
                            .font(.system(size: 10, weight: .semibold))
                        Text("Continue Where You Left Off")
                            .font(.system(size: 12.5, weight: .semibold, design: .serif))
                    }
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
                .keyboardShortcut(.defaultAction)
                .help("Jump to the saved position, paused")
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
        }
        .frame(maxWidth: 440)
        .background(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .fill(ReadingPalette.paperGlow(scheme))
                .shadow(
                    color: .black.opacity(scheme == .dark ? 0.5 : 0.2),
                    radius: 28, y: 12
                )
        )
        .overlay(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(ReadingPalette.brand(scheme).opacity(0.22))
        )
    }
}
