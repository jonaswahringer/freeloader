import SwiftUI

/// The preparation moment (ticket 28) — what the wait before the first read
/// looks like.
///
/// What this replaces: one indeterminate `ProgressView`, a grey rectangle, and
/// a fixed string that never changed. It told the reader nothing about what was
/// happening or how long it would take.
///
/// **It stays on the shelf rather than taking the screen over.** A takeover
/// would frame the moment more strongly, but it traps the reader in a modal for
/// three to seven seconds and then owes them an escape hatch — a lot of
/// ceremony for a wait most readers will spend looking at the card anyway. The
/// bridge from ticket 24's cool shelf to the warm reading page is built out of
/// **colour over time** instead: the card is shelf-cool at 0% and page-warm at
/// 100%, so a book visibly becomes the thing the reader is about to read,
/// in place, without a scene change.
///
/// The motion is chosen to run on the **render server** rather than from
/// per-frame state updates (see `breathing` and `PreparationBar`), so it cannot
/// be starved by a busy main actor.
///
/// Honesty about *why*, since the ticket predicted otherwise: this turned out
/// to be cheap insurance rather than a fix for a live problem. The ticket
/// flagged the main-actor persist stage as the thing that would stutter the
/// animation exactly when the reader was watching — but `PDFImporter.importPDF`
/// does its heavy work inside a `Task.detached`, and `saving`, the only
/// genuinely main-actor stage, **measures 43 microseconds**. The main thread is
/// essentially never blocked here. Writing the motion this way costs nothing
/// and survives a future stage that is less well behaved (ticket 32 is about to
/// add one), so it stays — but nobody should believe it rescued a stutter that
/// was ever observed.
struct PreparationCard: View {
    let preparation: BookPreparer.Preparation
    var onDismiss: (() -> Void)? = nil

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var breathing = false
    /// The stage the caption is currently naming, which deliberately lags the
    /// real one — see `holdCaption`.
    @State private var shownStage: PreparationStage?
    @State private var captionHold: Task<Void, Never>?

    private var progress: PreparationProgress { preparation.progress }

    /// Measured on this machine, one real import: reading 2.887s, structuring
    /// 0.305s, cover 0.151s, typesetting 0.750s — and **saving 0.000043s**.
    /// A caption naming a stage that lasts 43 microseconds does not read as
    /// information, it reads as a glitch, and a row of them looks like the app
    /// convulsing right before it hands over the book.
    ///
    /// So the caption holds each stage for a beat and then jumps to whatever is
    /// running *now* — it skips micro-stages rather than queueing them, because
    /// the point is to name what the app is spending the reader's time on, and
    /// a stage that took no time did not spend any. The BAR is not delayed by
    /// this: it stays exactly on the real signal, so the two never disagree by
    /// more than one label's worth of lag.
    private static let minCaptionDwell = Duration.milliseconds(420)

    /// 0 → shelf-cool, 1 → page-warm. The card's own temperature *is* the
    /// progress signal, which is why the fill and the border both read it.
    private var warmth: Double {
        switch progress.phase {
        case .preparing: min(max(progress.fraction, 0), 1)
        case .ready: 1
        case .failed: 0
        }
    }

    var body: some View {
        HStack(spacing: 14) {
            plate
            VStack(alignment: .leading, spacing: 6) {
                Text(preparation.title)
                    .font(.system(.callout, design: .serif).weight(.medium))
                    .foregroundStyle(PreparationPalette.ink(warmth: warmth, scheme))
                    .lineLimit(1)
                caption
                if case .failed = progress.phase {} else {
                    PreparationBar(
                        fraction: progress.fraction,
                        warmth: warmth,
                        settled: progress.phase != .preparing,
                        scheme: scheme
                    )
                    .frame(maxWidth: 220)
                }
            }
            Spacer(minLength: 0)
            // A way out during the wait, not only after it.
            //
            // The card used to offer its button only once the work had failed,
            // which left the one state that can actually last — a 500-page
            // extraction — as the state with no stop. The reader who has just
            // realised they dropped the wrong book had to sit through it or
            // quit the app.
            //
            // Cancel and Dismiss are one control wearing two words: both mean
            // "take this off my shelf", and `BookPreparer.dismiss(id:)` already
            // does the right thing for either. The verb changes because the
            // consequence does — one calls off work, the other clears a
            // finished report — and mislabeling that is how a reader ends up
            // afraid to press it. The ready state keeps no button at all: it
            // retires itself in about a second, so a control there would be a
            // race the reader can only lose.
            if let onDismiss {
                switch progress.phase {
                case .preparing:
                    quietButton("Cancel", action: onDismiss)
                case .failed:
                    quietButton("Dismiss", action: onDismiss)
                case .ready:
                    EmptyView()
                }
            }
        }
        .padding(14)
        .background {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(PreparationPalette.card(warmth: warmth, scheme))
                .overlay {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(
                            PreparationPalette.accent(warmth: warmth, scheme)
                                .opacity(0.10 + 0.22 * warmth),
                            lineWidth: 1
                        )
                }
        }
        // One spring for the whole temperature change, so fill, border, ink and
        // bar warm together as a single object rather than as four things that
        // happen to agree.
        .animation(.smooth(duration: 0.55), value: warmth)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(accessibilityLabel)
        .onAppear { shownStage = progress.stage }
        .onChange(of: progress.stage) { _, _ in holdCaption() }
        .onDisappear { captionHold?.cancel() }
    }

    /// Deliberately the quietest thing on the card. The bar is what the reader
    /// is here to watch; an escape hatch that competes with it turns a wait
    /// into a decision.
    private func quietButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(.borderless)
            .font(.system(size: 11.5))
            .foregroundStyle(LibraryPalette.inkQuiet(scheme))
    }

    // MARK: Plate — the icon that carries the "something is happening" signal

    private var plate: some View {
        RoundedRectangle(cornerRadius: 4, style: .continuous)
            .fill(PreparationPalette.plate(warmth: warmth, scheme))
            .frame(width: BookCoverView.aspect * 56, height: 56)
            .overlay {
                Image(systemName: symbol)
                    .font(.system(size: 17, weight: .light))
                    .foregroundStyle(PreparationPalette.accent(warmth: warmth, scheme))
                    // The breath is a single implicit `repeatForever` animation
                    // committed once on appear. That matters: it is handed to
                    // the render server, so it keeps moving even while the
                    // main actor is blocked in the persist stage. A
                    // TimelineView or a Timer would stutter to a halt at
                    // exactly the moment the reader is watching hardest, and
                    // would read as the app hanging.
                    .opacity(breathingOpacity)
                    .scaleEffect(breathing && animates ? 1.06 : 1)
                    .animation(
                        animates
                            ? .easeInOut(duration: 1.15).repeatForever(autoreverses: true)
                            : nil,
                        value: breathing
                    )
                    // `contentTransition` keeps the symbol swap from popping
                    // when a stage completes.
                    .contentTransition(.symbolEffect(.replace))
            }
            .onAppear { breathing = true }
    }

    /// Still form for Reduce Motion, and nothing breathes once the work is done.
    private var animates: Bool { !reduceMotion && progress.phase == .preparing }

    private var breathingOpacity: Double {
        guard animates else { return 1 }
        return breathing ? 1 : 0.45
    }

    private var symbol: String {
        switch progress.phase {
        case .preparing: (shownStage ?? progress.stage).symbol
        case .ready: "book"
        case .failed: "exclamationmark.triangle"
        }
    }

    // MARK: Copy

    @ViewBuilder
    private var caption: some View {
        switch progress.phase {
        case .preparing:
            // No elapsed-time readout, deliberately. Claude Code earns its
            // timer because its waits run to minutes; on a three-second wait a
            // ticking number invites the reader to watch the number instead of
            // the work, and makes five seconds feel like thirty.
            Text((shownStage ?? progress.stage).caption(for: preparation.format))
                .font(.system(size: 11.5))
                .foregroundStyle(PreparationPalette.inkQuiet(warmth: warmth, scheme))
                .contentTransition(.opacity)
                .animation(.easeInOut(duration: 0.22), value: shownStage)
        case .ready:
            Text("Ready to read")
                .font(.system(size: 11.5, weight: .medium))
                .foregroundStyle(PreparationPalette.accent(warmth: 1, scheme))
        case .failed(let reason):
            // The failure degrades the card in place rather than throwing an
            // alert over it: a bar that vanishes behind a dialog loses the
            // thread of what was happening, and the reader has to reconstruct
            // which book failed.
            Text(reason)
                .font(.system(size: 11.5))
                .foregroundStyle(LibraryPalette.inkQuiet(scheme))
                .lineLimit(2)
        }
    }

    /// Lets the caption settle before it moves on. Reads the *live* stage when
    /// the beat expires rather than the one that triggered the hold, so a burst
    /// of instant stages collapses into one legible step instead of a strobe.
    private func holdCaption() {
        guard captionHold == nil else { return }
        captionHold = Task { @MainActor in
            try? await Task.sleep(for: Self.minCaptionDwell)
            captionHold = nil
            guard !Task.isCancelled else { return }
            if shownStage != progress.stage { shownStage = progress.stage }
        }
    }

    private var accessibilityLabel: String {
        switch progress.phase {
        case .preparing:
            "\(preparation.title). \(progress.stage.caption(for: preparation.format)). \(Int(progress.fraction * 100)) percent."
        case .ready: "\(preparation.title). Ready to read."
        case .failed(let reason): "\(preparation.title). Could not be prepared. \(reason)"
        }
    }
}

// MARK: - The bar

/// The progress bar, which must never lie and must never freeze.
///
/// Ticket 27 made the underlying signal honest — stage boundaries are real, and
/// `StageWeights` weights them by *measured* durations on this machine, so the
/// bar does not sit at 20% through the half of the wait that extraction owns.
/// What this view adds is the behaviour *between* boundaries.
///
/// A bar that only moves on stage changes freezes for seconds at a time, which
/// reads as a hang. So within a stage the fill eases toward — but never reaches
/// — the next boundary, over the stage's measured duration. If the stage
/// overruns its estimate the fill decelerates and parks just short of the
/// boundary instead of stopping dead or, worse, marching past it. It can only
/// ever be *behind* the truth, never ahead of it, which is the honest direction
/// to be wrong in.
///
/// The easing is one committed animation per stage, so like the breathing icon
/// it keeps moving while the main actor is blocked.
private struct PreparationBar: View {
    let fraction: Double
    let warmth: Double
    let settled: Bool
    let scheme: ColorScheme

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var displayed: Double = 0

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(LibraryPalette.hairline(scheme))
                Capsule()
                    .fill(PreparationPalette.accent(warmth: warmth, scheme))
                    .frame(width: max(geo.size.width * displayed, 3))
            }
        }
        .frame(height: 4)
        .onAppear { retarget(to: fraction) }
        .onChange(of: fraction) { _, new in retarget(to: new) }
        .onChange(of: settled) { _, done in if done { retarget(to: fraction) } }
    }

    private func retarget(to boundary: Double) {
        guard !settled else {
            withAnimation(reduceMotion ? nil : .smooth(duration: 0.3)) { displayed = 1 }
            return
        }
        // Land the completed portion immediately — it is fact — then creep
        // through the stage that is actually running.
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.25)) {
            displayed = boundary
        }
        guard !reduceMotion else { return }
        let headroom = PreparationBar.creepCeiling * (1 - boundary)
        guard headroom > 0.001 else { return }
        withAnimation(.easeOut(duration: PreparationBar.creep)) {
            displayed = boundary + headroom
        }
    }

    /// How far into the REMAINING bar a running stage is allowed to creep.
    /// Never 1: arriving at the end while work continues is the lie.
    private static let creepCeiling = 0.55
    /// Deliberately longer than any stage is expected to take, because
    /// `easeOut` means the visible motion is nearly all in the first moments —
    /// so a fast stage still looks lively and a slow one still looks alive.
    private static let creep: TimeInterval = 12
}

// MARK: - Palette

/// The bridge between ticket 24's cool shelf (218°) and the reading page's warm
/// paper (38°), expressed as a single `warmth` parameter.
///
/// Both palettes are already hue-seeded, so "the card warms as it progresses"
/// is a literal hue interpolation rather than a set of hand-picked in-between
/// colours — which means it cannot drift out of agreement with either room if
/// one of them is retuned.
enum PreparationPalette {
    /// 218° — `LibraryPalette`'s seed.
    private static let cool = 0.605
    /// 38° — `ReadingPalette`'s seed, the amber the page is made of.
    private static let warm = 0.105

    static func hue(_ warmth: Double) -> Double {
        // Interpolated the short way round the wheel (218° → 38° descending),
        // which passes through violet/red rather than green. Green would read
        // as a different product.
        cool + (warm - cool) * min(max(warmth, 0), 1)
    }

    static func card(warmth: Double, _ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: hue(warmth), saturation: 0.13 + 0.05 * warmth, brightness: 0.175 + 0.02 * warmth)
            : Color(hue: hue(warmth), saturation: 0.015 + 0.05 * warmth, brightness: 1.0 - 0.02 * warmth)
    }

    static func plate(warmth: Double, _ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: hue(warmth), saturation: 0.16 + 0.09 * warmth, brightness: 0.24 + 0.06 * warmth)
            : Color(hue: hue(warmth), saturation: 0.06 + 0.10 * warmth, brightness: 0.94)
    }

    static func ink(warmth: Double, _ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: hue(warmth), saturation: 0.05, brightness: 0.94)
            : Color(hue: hue(warmth), saturation: 0.38, brightness: 0.16)
    }

    static func inkQuiet(warmth: Double, _ scheme: ColorScheme) -> Color {
        ink(warmth: warmth, scheme).opacity(scheme == .dark ? 0.55 : 0.60)
    }

    /// Amber at both ends — the app's single accent means the same thing in
    /// both rooms, so it warms only slightly rather than travelling the hue.
    static func accent(warmth: Double, _ scheme: ColorScheme) -> Color {
        Color(
            hue: 0.105,
            saturation: scheme == .dark ? 0.62 + 0.14 * warmth : 0.70 + 0.14 * warmth,
            brightness: scheme == .dark ? 0.78 + 0.10 * warmth : 0.72
        )
    }
}
