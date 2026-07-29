import CoreGraphics
import CoreText
import Foundation

// A deliberately small inline markup so a book file reads as prose:
//
//   **bold**   *italic*   `mono`   [^a footnote]   ^{sup}   _{sub}
//
// Plus the typographic tidying a real typesetter would do — curly quotes,
// en/em dashes, ellipses — because the importer's hyphenation and furniture
// heuristics should be tested against text that looks like it came off a press,
// not out of a plain-text file.

/// Collects footnotes in encounter order so the renderer can print the ones
/// whose markers actually landed on a given page.
final class FootnoteRegistry {
    private(set) var texts: [Int: String] = [:]
    private var next = 1

    func register(_ text: String) -> Int {
        let n = next
        next += 1
        texts[n] = text
        return n
    }

    func text(_ number: Int) -> String? { texts[number] }
}

extension NSAttributedString.Key {
    /// Marks the superscript glyph so the renderer can find which footnotes a
    /// page's visible range pulled in.
    static let fixtureFootnote = NSAttributedString.Key("fixtureFootnote")
}

struct MarkupStyle {
    var family: FontFamily
    var mono: FontFamily
    var size: CGFloat
    var color: CGColor
    var base: FontStyle = []
    var monoSize: CGFloat?
    var smartQuotes: Bool = true
    /// Insert soft hyphens so justified setting can break inside long words —
    /// the line endings a text extractor has to stitch back together.
    var hyphenate: Bool = false

    func font(_ style: FontStyle) -> CTFont { Fonts.font(family, base.union(style), size) }
}

enum Markup {
    /// Parses `source` into an attributed string, registering any footnotes it
    /// finds. Pass `footnotes: nil` to render text that cannot itself carry
    /// footnotes (a footnote body, a caption).
    static func attributed(_ source: String, style: MarkupStyle,
                           footnotes: FootnoteRegistry? = nil) -> NSAttributedString {
        let out = NSMutableAttributedString()
        var plain = ""
        var active: FontStyle = []
        var inCode = false
        var openDouble = true

        func flush() {
            guard !plain.isEmpty else { return }
            var text = style.smartQuotes && !inCode
                ? typeset(plain, openDouble: &openDouble)
                : plain
            if style.hyphenate, !inCode { text = softHyphenate(text) }
            var attrs: [NSAttributedString.Key: Any] = [
                .ctColor: style.color,
            ]
            if inCode {
                attrs[.ctFont] =
                    Fonts.font(style.mono, [], style.monoSize ?? style.size * 0.92)
            } else {
                attrs[.ctFont] = style.font(active)
            }
            out.append(NSAttributedString(string: text, attributes: attrs))
            plain = ""
        }

        let scalars = Array(source)
        var i = 0
        while i < scalars.count {
            let c = scalars[i]

            if c == "`" {
                flush()
                inCode.toggle()
                i += 1
                continue
            }
            if inCode {
                plain.append(c)
                i += 1
                continue
            }

            if c == "*" {
                let double = i + 1 < scalars.count && scalars[i + 1] == "*"
                flush()
                if double {
                    active.formSymmetricDifference(.bold)
                    i += 2
                } else {
                    active.formSymmetricDifference(.italic)
                    i += 1
                }
                continue
            }

            // [^ footnote body ] — nesting-free, so a plain scan to the matching ].
            if c == "[", i + 1 < scalars.count, scalars[i + 1] == "^" {
                var j = i + 2
                var body = ""
                var depth = 1
                while j < scalars.count {
                    if scalars[j] == "[" { depth += 1 }
                    if scalars[j] == "]" { depth -= 1; if depth == 0 { break } }
                    body.append(scalars[j])
                    j += 1
                }
                flush()
                if let footnotes {
                    let number = footnotes.register(body.trimmingCharacters(in: .whitespaces))
                    out.append(marker(String(number), style: style, footnote: number))
                }
                i = j + 1
                continue
            }

            // ^{…} and _{…}
            if (c == "^" || c == "_"), i + 1 < scalars.count, scalars[i + 1] == "{" {
                var j = i + 2
                var body = ""
                while j < scalars.count, scalars[j] != "}" { body.append(scalars[j]); j += 1 }
                flush()
                out.append(shifted(body, up: c == "^", style: style, active: active))
                i = j + 1
                continue
            }

            plain.append(c)
            i += 1
        }
        flush()
        return out
    }

    /// The superscript reference number itself.
    private static func marker(_ text: String, style: MarkupStyle, footnote: Int) -> NSAttributedString {
        NSAttributedString(string: text, attributes: [
            .ctFont: Fonts.font(style.family, [], style.size * 0.66),
            .ctBaselineOffset: style.size * 0.34,
            .ctColor: style.color,
            .fixtureFootnote: footnote,
        ])
    }

    private static func shifted(_ text: String, up: Bool, style: MarkupStyle,
                                active: FontStyle) -> NSAttributedString {
        NSAttributedString(string: text, attributes: [
            .ctFont:
                Fonts.font(style.family, style.base.union(active), style.size * 0.70),
            .ctBaselineOffset:
                up ? style.size * 0.32 : -style.size * 0.16,
            .ctColor: style.color,
        ])
    }

    /// Curly quotes, dashes, ellipses. `openDouble` threads across runs so a
    /// quotation broken by an *italic* word still closes correctly.
    static func typeset(_ s: String, openDouble: inout Bool) -> String {
        var out = ""
        let chars = Array(s)
        for (i, c) in chars.enumerated() {
            let prev: Character? = i > 0 ? chars[i - 1] : nil
            let nextC: Character? = i + 1 < chars.count ? chars[i + 1] : nil
            switch c {
            case "\"":
                out.append(openDouble ? "\u{201C}" : "\u{201D}")
                openDouble.toggle()
            case "'":
                let insideWord = (prev?.isLetter ?? false) && (nextC?.isLetter ?? false)
                out.append(insideWord || (prev?.isLetter ?? false) ? "\u{2019}" : "\u{2018}")
            case "-":
                if prev == "-" { continue }              // already emitted below
                if nextC == "-" {
                    let emDash = i + 2 < chars.count && chars[i + 2] == "-"
                    out.append(emDash ? "\u{2014}" : "\u{2013}")
                } else {
                    out.append(c)
                }
            case ".":
                if prev == "." { continue }
                if nextC == ".", i + 2 < chars.count, chars[i + 2] == "." {
                    out.append("\u{2026}")
                } else {
                    out.append(c)
                }
            default:
                out.append(c)
            }
        }
        return out
    }

    // CoreText has no hyphenation factor of its own: it breaks at a soft
    // hyphen and draws the hyphen there, so hyphenation means inserting
    // U+00AD at the points the locale's dictionary allows.
    private static let hyphenLocale = Locale(identifier: "en_US") as CFLocale

    static func softHyphenate(_ text: String) -> String {
        guard CFStringIsHyphenationAvailableForLocale(hyphenLocale) else { return text }
        let ns = text as NSString
        guard ns.length > 7 else { return text }
        let full = CFRangeMake(0, ns.length)
        let cf = text as CFString

        // Word boundaries, so a break can be held three characters clear of
        // each end — two-letter fragments are legal and look like errors.
        var wordStart = 0
        var boundaries: [(Int, Int)] = []
        for index in 0...ns.length {
            let isLetter = index < ns.length
                && CharacterSet.letters.contains(UnicodeScalar(ns.character(at: index))!)
            if !isLetter {
                if index - wordStart >= 8 { boundaries.append((wordStart, index)) }
                wordStart = index + 1
            }
        }
        guard !boundaries.isEmpty else { return text }

        var breaks = Set<Int>()
        for (start, end) in boundaries {
            var scan = start + 3
            while scan < end - 2 {
                let location = CFStringGetHyphenationLocationBeforeIndex(
                    cf, scan, full, 0, hyphenLocale, nil)
                guard location != kCFNotFound, location > start + 2, location < end - 2 else {
                    scan += 1
                    continue
                }
                breaks.insert(location)
                // The API answers with the break *before* `scan`, which can sit
                // behind where we already are — so the scan only ever moves on.
                scan = max(scan + 1, location + 3)
            }
        }
        guard !breaks.isEmpty else { return text }

        var out = ""
        out.reserveCapacity(text.count + breaks.count)
        for index in 0..<ns.length {
            if breaks.contains(index) { out.append("\u{00AD}") }
            out.append(Character(UnicodeScalar(ns.character(at: index)) ?? " "))
        }
        return out
    }

    /// Markup stripped to its bare text — used for running heads, chapter
    /// titles, contents entries and table cells. Still typographically set, so
    /// a title's apostrophe matches the body's.
    static func plain(_ source: String, smartQuotes: Bool = true) -> String {
        var out = ""
        var i = source.startIndex
        while i < source.endIndex {
            let c = source[i]
            if c == "*" || c == "`" { i = source.index(after: i); continue }
            if c == "[", source.index(after: i) < source.endIndex,
               source[source.index(after: i)] == "^" {
                var j = source.index(i, offsetBy: 2)
                while j < source.endIndex, source[j] != "]" { j = source.index(after: j) }
                i = j < source.endIndex ? source.index(after: j) : j
                continue
            }
            out.append(c)
            i = source.index(after: i)
        }
        guard smartQuotes else { return out }
        var openDouble = true
        return typeset(out, openDouble: &openDouble)
    }
}

// MARK: - Paragraph styles

enum ParagraphAlign { case left, center, right, justified }

/// A paragraph style described in ordinary terms, then converted once. The
/// conversion allocates each setting's value so the pointers handed to
/// `CTParagraphStyleCreate` outlive the call that builds them.
struct ParagraphSpec {
    var align: ParagraphAlign = .left
    var lineHeight: CGFloat
    var firstLineIndent: CGFloat = 0
    var headIndent: CGFloat = 0
    /// Negative values inset the right edge, which is how CoreText reads it.
    var tailIndent: CGFloat = 0
    var spacingBefore: CGFloat = 0
    var spacingAfter: CGFloat = 0

    func make() -> CTParagraphStyle {
        var alignment: CTTextAlignment
        switch align {
        case .left: alignment = .left
        case .center: alignment = .center
        case .right: alignment = .right
        case .justified: alignment = .justified
        }
        let alignBox = UnsafeMutablePointer<CTTextAlignment>.allocate(capacity: 1)
        alignBox.initialize(to: alignment)
        let floats: [(CTParagraphStyleSpecifier, CGFloat)] = [
            (.minimumLineHeight, lineHeight),
            (.maximumLineHeight, lineHeight),
            (.firstLineHeadIndent, firstLineIndent),
            (.headIndent, headIndent),
            (.tailIndent, tailIndent),
            (.paragraphSpacingBefore, spacingBefore),
            (.paragraphSpacing, spacingAfter),
        ]
        let floatBox = UnsafeMutablePointer<CGFloat>.allocate(capacity: floats.count)
        defer {
            alignBox.deallocate()
            floatBox.deallocate()
        }

        var settings: [CTParagraphStyleSetting] = [
            CTParagraphStyleSetting(spec: .alignment,
                                    valueSize: MemoryLayout<CTTextAlignment>.size, value: alignBox),
        ]
        for (index, entry) in floats.enumerated() {
            (floatBox + index).initialize(to: entry.1)
            settings.append(CTParagraphStyleSetting(spec: entry.0,
                                                    valueSize: MemoryLayout<CGFloat>.size,
                                                    value: floatBox + index))
        }
        return CTParagraphStyleCreate(settings, settings.count)
    }
}

extension NSAttributedString.Key {
    /// CoreText reads its own attribute keys — AppKit's `.font` and
    /// `.foregroundColor` are different strings and would be ignored outright.
    static let ctFont = NSAttributedString.Key(kCTFontAttributeName as String)
    static let ctColor = NSAttributedString.Key(kCTForegroundColorAttributeName as String)
    static let ctBaselineOffset = NSAttributedString.Key(kCTBaselineOffsetAttributeName as String)
    static let paragraphStyleCT = NSAttributedString.Key(kCTParagraphStyleAttributeName as String)
}
