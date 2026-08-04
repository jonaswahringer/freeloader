import SwiftUI
import UniformTypeIdentifiers
#if os(macOS)
import AppKit
#endif

/// Whether Freeloader is the app the system opens this kind of file with, and
/// the one call that changes it.
///
/// Kept behind a named seam rather than sprinkled at the call site because it
/// is the only code in the app that writes outside its own store — a default
/// handler is a machine-wide setting, and something that alters what happens
/// when the reader double-clicks a file anywhere in their system deserves to be
/// one obvious, findable thing.
@MainActor
enum DefaultReaderRole {
    /// The file kinds Freeloader is willing to claim.
    ///
    /// Deliberately the same short list `Info.plist` declares, and derived from
    /// the file's own extension rather than from anything the importer decided.
    /// A Markdown *folder* book has no extension and gets `nil`, which is
    /// correct: there is no such thing as being the default app for a folder,
    /// and offering it would be an offer we cannot honour.
    static func claimableType(forFileNamed name: String?) -> UTType? {
        switch (name as NSString?)?.pathExtension.lowercased() {
        case "pdf": .pdf
        case "md", "markdown": UTType(filenameExtension: "md")
        default: nil
        }
    }

    static func isDefault(for type: UTType) -> Bool {
        #if os(macOS)
        guard let current = NSWorkspace.shared.urlForApplication(toOpen: type) else { return false }
        return current.standardizedFileURL == Bundle.main.bundleURL.standardizedFileURL
        #else
        false
        #endif
    }

    static func claim(_ type: UTType) async throws {
        #if os(macOS)
        try await NSWorkspace.shared.setDefaultApplication(
            at: Bundle.main.bundleURL, toOpen: type
        )
        #endif
    }

    /// A "no" is remembered per file kind, and remembered forever.
    ///
    /// Asked once is generous; asked every time a file arrives is the behaviour
    /// that makes people stop opening files with an app. Saying yes needs no
    /// memory at all — `isDefault` becomes true and the offer stops being true
    /// with it.
    static func wasDeclined(_ type: UTType) -> Bool {
        UserDefaults.standard.bool(forKey: declineKey(type))
    }

    static func recordDecline(_ type: UTType) {
        UserDefaults.standard.set(true, forKey: declineKey(type))
    }

    private static func declineKey(_ type: UTType) -> String {
        "declinedDefaultReaderRole.\(type.identifier)"
    }
}

/// The offer's three states. `.idle` includes "already the default", "already
/// said no", and "this isn't a kind of file we can claim" — every reason not to
/// ask collapses to not asking.
enum DefaultReaderOfferPhase {
    case idle
    case offering
    case claimed
}

/// A slim strip between the toolbar and the page, and nothing more than that.
///
/// It appears at most once per file kind, in a reader the person is seeing for
/// the first time, about a file they have not yet decided to keep. That is a
/// lot of provisional at once, so the bar takes the smallest shape that can
/// still carry a real question: one line, two buttons, no icon, no colour, and
/// no ability to cover a single word of the book — it insets the page rather
/// than floating over it.
struct DefaultReaderBar: View {
    let type: UTType
    let phase: DefaultReaderOfferPhase
    let claim: () -> Void
    let decline: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 12) {
            Text(message)
                .font(.system(size: 12))
                .foregroundStyle(.secondary)
                .contentTransition(.opacity)

            Spacer(minLength: 0)

            if phase == .offering {
                Button("Not Now", action: decline)
                    .buttonStyle(.plain)
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)

                Button("Set Default", action: claim)
                    .font(.system(size: 12))
                    .controlSize(.small)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.ultraThinMaterial)
        .overlay(alignment: .bottom) {
            Rectangle().fill(.separator).frame(height: 0.5)
        }
        // One region to VoiceOver, so it is heard as a single offer rather than
        // as loose text that happens to sit near two buttons.
        .accessibilityElement(children: .contain)
        .accessibilityLabel(message)
        .animation(reduceMotion ? .default : ReadingMotion.controls, value: phase)
    }

    private var message: String {
        let kind = type == .pdf ? "PDFs" : "Markdown files"
        return switch phase {
        case .claimed: "\(kind) now open in Freeloader."
        // Phrased as what will happen from now on, not as "make default" —
        // the setting is machine-wide, and the sentence should say so before
        // the button is pressed rather than after.
        default: "Open \(kind) in Freeloader from now on?"
        }
    }
}

enum DefaultReaderTunables {
    /// How long the confirmation stays before the bar leaves. Longer than the
    /// `+` receipt because this one reports a change *outside* the app, and
    /// that is worth a beat more than filing a book on your own shelf.
    static let confirmationHold: Duration = .seconds(1.6)
}
