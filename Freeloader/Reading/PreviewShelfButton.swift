import SwiftUI
import UniformTypeIdentifiers

/// The preview reader's one library control, and the whole of its interface.
///
/// A book opened from Finder is not on the shelf, so the slot where the back
/// chevron would sit has nothing behind it the reader asked for — they asked
/// for *this file*, and the library is somewhere they have not been. Putting a
/// back button there offers an exit from a room they never entered. The slot
/// holds the only decision the moment actually contains instead: keep it.
///
/// And once it is kept, the same slot becomes the way back, because now there
/// genuinely is a shelf with this book on it. One control, two truths, in the
/// order they become true.
///
/// The beat in between is not decoration. Filing a book is otherwise
/// invisible — the page does not change, and the shelf is a screen away — so
/// without it the reader presses `+` and watches their only control silently
/// turn into a different button, which reads as a misfire. `Added` is the
/// receipt, and it is brief (see `PreviewShelfTunables.confirmationHold`)
/// because it is an acknowledgement, not an announcement.
struct PreviewShelfButton: View {
    enum Phase {
        /// Not a preview at all — the control is not rendered.
        case none
        /// On the shelf's doorstep: `+`.
        case offer
        /// Just filed. Holding the receipt.
        case confirming
        /// Filed, and now the way back.
        case filed
    }

    let phase: Phase
    let add: () -> Void
    let back: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Button(action: act) {
            HStack(spacing: 4) {
                Image(systemName: glyph)
                    // The three glyphs are different widths; a fixed slot keeps
                    // the *label* the only thing that moves, so the growth
                    // reads as words arriving rather than the button squirming.
                    .frame(width: 12)
                    .contentTransition(.symbolEffect(.replace.downUp))

                if let label {
                    Text(label)
                        .transition(
                            .opacity.combined(with: .move(edge: .leading))
                        )
                }
            }
            .fixedSize()
        }
        // The receipt is a state the reader passes through, not one they act
        // in. Left live it is a button that files the book a second time.
        .disabled(phase == .confirming)
        .help(helpText)
        .accessibilityLabel(accessibilityLabel)
        .animation(reduceMotion ? .default : ReadingMotion.controls, value: phase)
    }

    private func act() {
        switch phase {
        case .offer: add()
        case .filed: back()
        case .confirming, .none: break
        }
    }

    private var glyph: String {
        switch phase {
        case .none, .offer: "plus"
        case .confirming: "checkmark"
        case .filed: "chevron.backward"
        }
    }

    /// `+` stands alone. It is the universal add, the tooltip says the rest,
    /// and a wordless button here is what makes the later arrival of `Library`
    /// legible as a change of meaning rather than a change of wording.
    private var label: String? {
        switch phase {
        case .none, .offer: nil
        case .confirming: "Added"
        case .filed: "Library"
        }
    }

    private var helpText: String {
        switch phase {
        case .none, .offer: "Add to Library"
        case .confirming: "Added to your library"
        case .filed: "Back to Library"
        }
    }

    private var accessibilityLabel: String {
        // VoiceOver gets the sentence, never the glyph — and never the silent
        // `+` a sighted reader can infer from the tooltip.
        helpText
    }
}

/// Everything the reading view owes a preview, as one modifier.
///
/// Bundled rather than applied inline for a mechanical reason: `ReadingView.body`
/// has sat at the Swift type-checker's limit since ticket 34, and four more
/// modifiers on that chain tipped it into "unable to type-check in reasonable
/// time". They also genuinely belong together — hiding the chevron, holding the
/// receipt, and discarding an unkept book are three halves of the same rule.
private struct PreviewShelving: ViewModifier {
    @Binding var phase: PreviewShelfButton.Phase
    let shelvings: Int
    /// The kind of file this book came from, when it is one the app can claim
    /// as a default. Nil for a shelf book, a folder book, or any format not in
    /// `Info.plist` — all three of which mean the offer never arises.
    let claimableType: UTType?
    let discard: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var offer: DefaultReaderOfferPhase = .idle

    func body(content: Content) -> some View {
        content
            // The system chevron and the shelf control want the same slot, and
            // only one of them is ever true: until the book is kept there is no
            // shelf entry to go back to, and `PreviewShelfButton` is what hands
            // the reader the way out once there is.
            .navigationBarBackButtonHidden(phase != .none)
            .sensoryFeedback(.success, trigger: shelvings)
            .onDisappear(perform: discard)
            // An inset, not an overlay: the bar asks about the reader's *system*
            // while they are trying to read a book, so the least it can do is
            // not stand on the book. Same reasoning as ticket 33's search panel.
            .safeAreaInset(edge: .top, spacing: 0) { defaultBar }
            .task(id: phase) {
                guard phase == .confirming else { return }
                try? await Task.sleep(for: PreviewShelfTunables.confirmationHold)
                // A reader who left during the receipt does not need the
                // control they can no longer see to finish its animation.
                guard !Task.isCancelled else { return }
                withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
                    phase = .filed
                }
            }
            .task(id: offerKey) { await runOffer() }
    }

    @ViewBuilder
    private var defaultBar: some View {
        if offer != .idle, let claimableType {
            DefaultReaderBar(
                type: claimableType,
                phase: offer,
                claim: claim,
                decline: decline
            )
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }

    /// Keyed on BOTH phases, so every state the offer can reach gets its own
    /// run of `runOffer` — the confirmation's timed exit is the one that needs
    /// it, since nothing about the shelf phase changes when the reader presses
    /// Set Default. Each pass either advances the offer or falls out through a
    /// guard, so re-running on its own result settles rather than loops.
    private struct OfferKey: Equatable {
        let shelf: PreviewShelfButton.Phase
        let offer: DefaultReaderOfferPhase
    }

    private var offerKey: OfferKey { OfferKey(shelf: phase, offer: offer) }

    private func runOffer() async {
        switch offer {
        case .idle:
            // Every reason not to ask, in one place. A shelf book (`.none`)
            // never asks at all — the question is about files arriving from
            // outside, and a reader who opened this from their own shelf did
            // not arrive from outside.
            guard phase != .none,
                  let claimableType,
                  !DefaultReaderRole.isDefault(for: claimableType),
                  !DefaultReaderRole.wasDeclined(claimableType) else { return }
            withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
                offer = .offering
            }
        case .claimed:
            try? await Task.sleep(for: DefaultReaderTunables.confirmationHold)
            guard !Task.isCancelled else { return }
            withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
                offer = .idle
            }
        case .offering:
            break
        }
    }

    private func claim() {
        guard let claimableType else { return }
        Task { @MainActor in
            do {
                try await DefaultReaderRole.claim(claimableType)
                withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
                    offer = .claimed
                }
            } catch {
                // The system refused — a managed Mac, or another app holding
                // the role. Nothing to report: the reader asked for a
                // convenience, not an operation, and an error dialog over a
                // book they have not decided to keep would cost more than the
                // setting is worth. The bar simply leaves, and Finder's own
                // Get Info panel remains the way to do this deliberately.
                withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
                    offer = .idle
                }
            }
        }
    }

    private func decline() {
        guard let claimableType else { return }
        DefaultReaderRole.recordDecline(claimableType)
        withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
            offer = .idle
        }
    }
}

extension View {
    func previewShelving(
        phase: Binding<PreviewShelfButton.Phase>,
        shelvings: Int,
        claimableType: UTType?,
        discard: @escaping () -> Void
    ) -> some View {
        modifier(PreviewShelving(
            phase: phase,
            shelvings: shelvings,
            claimableType: claimableType,
            discard: discard
        ))
    }
}

enum PreviewShelfTunables {
    /// How long `Added` holds before the control becomes the way back.
    ///
    /// Long enough to be read at a glance and short enough that a reader who
    /// pressed `+` meaning to go straight to their shelf is not left tapping a
    /// disabled button. Just under a second is where both stop being true.
    static let confirmationHold: Duration = .seconds(0.9)
}
