import SwiftUI

/// What a chapter looks like in the moment before its text arrives.
///
/// A cold chapter jump — the chapter menu to somewhere far from where the
/// reader is sitting, so neither prefetched neighbour helps — has to build and
/// lay out the entire chapter before a single word can be drawn. On a book the
/// size of AOSA that is seconds, and until now those seconds looked exactly
/// like a finished page: a kicker, a title, and then nothing at all. Nothing is
/// indistinguishable from broken, so the reader clicks again, or goes back.
///
/// The wait line is deliberately LATE. Most jumps land in well under
/// `ChapterWaitTunables.grace` because `prefetchNeighbors` already warmed the
/// chapter, and an indicator that flashes on every ordinary page turn teaches a
/// reader that the app is slow at the exact moment it is being fast. It appears
/// only once a wait has gone on long enough to be worth explaining.
struct InterimChapterHeader: View {
    let kicker: String
    let title: String
    let fontSize: CGFloat
    let scheme: ColorScheme
    let reduceMotion: Bool

    /// False until the wait outlasts the grace period. Owned here rather than
    /// by `ReadingView` because its lifetime is exactly this view's: the header
    /// exists only while the chapter is missing, so appearing starts the clock
    /// and the text landing cancels it.
    @State private var waiting = false
    @State private var breathing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(kicker.uppercased())
                .font(.system(size: 12, weight: .semibold))
                .tracking(3.2)
                .foregroundStyle(ReadingPalette.brand(scheme))
            Text(title)
                .font(.system(size: fontSize * 1.9, weight: .bold, design: .serif))
                .foregroundStyle(ReadingPalette.ink(scheme))
            if waiting { waitLine }
        }
        .frame(maxWidth: min(fontSize * 34, 720), alignment: .leading)
        .task {
            try? await Task.sleep(for: ChapterWaitTunables.grace)
            guard !Task.isCancelled else { return }
            withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
                waiting = true
            }
        }
    }

    private var waitLine: some View {
        HStack(spacing: 9) {
            Circle()
                .fill(ReadingPalette.brand(scheme))
                .frame(width: 6, height: 6)
                // The same reasoning `PreparationCard` documents for its
                // breath, and it matters more here: this is an implicit
                // `repeatForever` committed once to the render server, so it
                // keeps moving while the main actor is inside the CoreText
                // layout pass. A TimelineView or a Timer would stall at
                // precisely the moment the reader is watching hardest — and a
                // frozen spinner says "hung" far louder than no spinner at all.
                .opacity(reduceMotion ? 1 : (breathing ? 1 : 0.25))
                .animation(
                    reduceMotion
                        ? nil
                        : .easeInOut(duration: 1.05).repeatForever(autoreverses: true),
                    value: breathing
                )
                .onAppear { breathing = true }

            // The import card's words for the same work, because it IS the same
            // work: the bionic build plus the CoreText column pass. A reader who
            // has watched a book import has already been taught this phrase.
            Text("Setting the type")
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(ReadingPalette.inkFaded(scheme))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Setting the type")
        // Announced rather than merely drawn: a reader using VoiceOver gets the
        // same "still working" that the pulse gives a sighted one.
        .accessibilityAddTraits(.updatesFrequently)
        .transition(.opacity)
    }
}

enum ChapterWaitTunables {
    /// How long a chapter may take to arrive before the wait is explained.
    ///
    /// Under this, saying nothing is the better answer — the page simply
    /// appears. Over it, the reader has begun to wonder, and the honest thing
    /// is to say what is taking the time.
    static let grace: Duration = .milliseconds(400)
}
