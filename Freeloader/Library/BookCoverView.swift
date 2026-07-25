import SwiftUI
import SwiftData
#if os(macOS)
import AppKit
#else
import UIKit
#endif

/// Ticket 24 — a book's face on the shelf.
///
/// Real cover when `CoverExtraction` was confident at import; otherwise a
/// generated one: a warm panel in the amber family with the book's subject icon
/// on it. The generated covers are deliberately *warm* while the shelf around
/// them is cool, so a column of them reads as books on a shelf rather than
/// rows in a table — and they vary only in hue, so the set still reads as one
/// library rather than a bag of colours.
struct BookCoverView: View {
    let book: Book
    var height: CGFloat

    @Environment(\.colorScheme) private var scheme

    /// Trade paperback-ish. Every cover on the shelf shares it, real or not,
    /// so a mixed shelf still lines up.
    static let aspect: CGFloat = 0.66

    private var width: CGFloat { (height * Self.aspect).rounded() }
    private var radius: CGFloat { min(max(height * 0.045, 3), 9) }

    var body: some View {
        Group {
            if let image = CoverImageCache.shared.image(for: book) {
                image
                    .resizable()
                    .aspectRatio(contentMode: .fill)
            } else {
                generated
            }
        }
        .frame(width: width, height: height)
        .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
        .overlay {
            // Keeps a pale cover from dissolving into a light-mode shelf.
            RoundedRectangle(cornerRadius: radius, style: .continuous)
                .strokeBorder(LibraryPalette.ink(scheme).opacity(0.10), lineWidth: 0.5)
        }
        .shadow(color: .black.opacity(scheme == .dark ? 0.45 : 0.18), radius: height * 0.05, y: height * 0.02)
        .accessibilityLabel(
            book.coverImageData == nil
                ? "\(book.title), \(book.subject.label)"
                : "\(book.title), cover"
        )
    }

    private var generated: some View {
        let hue = Self.warmHue(for: book.title)
        return ZStack {
            LinearGradient(
                colors: [
                    Color(hue: hue, saturation: 0.52, brightness: scheme == .dark ? 0.46 : 0.72),
                    Color(hue: max(hue - 0.02, 0), saturation: 0.72, brightness: scheme == .dark ? 0.22 : 0.44),
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            // Spine: the one detail that turns a coloured rectangle into a book.
            HStack(spacing: 0) {
                Color.white.opacity(0.13).frame(width: max(width * 0.055, 1.5))
                Color.clear
            }
            Image(systemName: book.subject.symbolName)
                .font(.system(size: height * 0.26, weight: .light))
                .foregroundStyle(Color(hue: hue, saturation: 0.16, brightness: 0.98).opacity(0.9))
                .offset(x: width * 0.03)
        }
    }

    /// Stable per-title hue inside the amber family (22°–52°, straddling the
    /// reading page's 38°). Deliberately *not* `hashValue`, which is seeded per
    /// launch — a book's colour must not change between runs.
    static func warmHue(for title: String) -> Double {
        var hash: UInt64 = 5381
        for scalar in title.unicodeScalars {
            hash = (hash &* 33) &+ UInt64(scalar.value)
        }
        return 0.061 + Double(hash % 997) / 997 * 0.083
    }
}

/// Decoded covers, kept for the life of the launch.
///
/// Rows redraw on every scroll band and every wiki-progress tick; decoding a
/// 400px PNG each time would put image decode on the scroll path, which is
/// exactly the class of mistake ticket 22 spent a profiler run undoing.
@MainActor
final class CoverImageCache {
    static let shared = CoverImageCache()

    private var images: [PersistentIdentifier: Image?] = [:]

    func image(for book: Book) -> Image? {
        let id = book.persistentModelID
        if let cached = images[id] { return cached }
        let decoded = book.coverImageData.flatMap(Self.decode)
        images[id] = decoded
        return decoded
    }

    /// Call when a book is deleted so its entry doesn't outlive it.
    func forget(_ book: Book) {
        images[book.persistentModelID] = nil
    }

    private static func decode(_ data: Data) -> Image? {
        #if os(macOS)
        guard let image = NSImage(data: data) else { return nil }
        return Image(nsImage: image)
        #else
        guard let image = UIImage(data: data) else { return nil }
        return Image(uiImage: image)
        #endif
    }
}
