import SwiftUI

/// The "you are about to leave this book" sheet (ticket 49).
///
/// Built like `ResumeModal` — scrim, card, the page's own serif — rather than
/// as a system alert, because it interrupts reading and should look like part
/// of the book's furniture instead of an error.
///
/// The destination is shown in two registers: the HOST large, because that is
/// what decides where the reader actually ends up, and the full URL small
/// beneath it, because a host alone cannot show that a link labelled "the
/// docs" points at a redirector. The label the reader clicked is shown too —
/// seeing the two together is the whole point of stopping.
struct ExternalLinkModal: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let url: URL
    /// The words the reader actually clicked.
    let label: String
    let onOpen: () -> Void
    let onAlwaysAllow: () -> Void
    let onCancel: () -> Void

    @State private var appeared = false

    var body: some View {
        ZStack {
            ReadingPalette.scrim(scheme)
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture(perform: onCancel)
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

    private var card: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 8) {
                Text("LEAVING THIS BOOK")
                    .font(.system(size: 11, weight: .semibold))
                    .tracking(3.2)
                    .foregroundStyle(ReadingPalette.brand(scheme))

                Text(LinkTrust.destinationLabel(url))
                    .font(.system(size: 17, weight: .medium, design: .serif))
                    .foregroundStyle(ReadingPalette.ink(scheme))
                    .lineLimit(2)
                    .textSelection(.enabled)

                Text(url.absoluteString)
                    .font(.system(size: 11.5, design: .monospaced))
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
                    .lineLimit(3)
                    .truncationMode(.middle)
                    .textSelection(.enabled)

                if !label.isEmpty {
                    Text("Linked from “\(label)”")
                        .font(.system(size: 12.5, design: .serif))
                        .foregroundStyle(ReadingPalette.inkFaded(scheme))
                        .lineLimit(2)
                        .padding(.top, 2)
                }
            }
            .padding(.horizontal, 22)
            .padding(.top, 20)
            .padding(.bottom, 18)
            .frame(maxWidth: 420, alignment: .leading)

            Rectangle()
                .fill(ReadingPalette.brand(scheme).opacity(0.13))
                .frame(height: 1)

            HStack(spacing: 10) {
                Button(action: onCancel) {
                    Text("Stay Here")
                        .font(.system(size: 12, weight: .semibold, design: .serif))
                        .foregroundStyle(ReadingPalette.inkFaded(scheme))
                        .padding(.horizontal, 12)
                        .frame(height: 32)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .keyboardShortcut(.cancelAction)

                Spacer(minLength: 0)

                // Deliberately NOT the default action: silencing every future
                // warning for a whole book should take a deliberate press, not
                // a reflexive Return.
                Button(action: onAlwaysAllow) {
                    Text("Don’t Ask Again for This Book")
                        .font(.system(size: 12, weight: .medium, design: .serif))
                        .foregroundStyle(ReadingPalette.inkFaded(scheme))
                        .padding(.horizontal, 12)
                        .frame(height: 32)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("Open this link and stop warning about links in this book")

                Button(action: onOpen) {
                    HStack(spacing: 6) {
                        Image(systemName: "arrow.up.forward")
                            .font(.system(size: 10, weight: .semibold))
                        Text("Open Link")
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
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
        }
        .frame(maxWidth: 460)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(ReadingPalette.brand(scheme).opacity(0.22))
        )
        .shadow(color: .black.opacity(scheme == .dark ? 0.5 : 0.18), radius: 28, y: 12)
    }
}
