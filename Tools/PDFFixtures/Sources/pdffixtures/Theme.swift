import CoreGraphics
import CoreText
import Foundation

// Page geometry, type scale and palette. A theme is what makes the four books
// look like four different presses rather than one template run four times —
// and, more usefully for a test file, it varies the exact signals the importer
// keys on: body point size, heading ratios, column count, mono face.

struct Theme {
    var pageSize: CGSize = .letter
    var marginTop: CGFloat = 84
    var marginBottom: CGFloat = 78
    var marginInner: CGFloat = 88
    var marginOuter: CGFloat = 88
    var columns: Int = 1
    var columnGap: CGFloat = 22

    var serif: FontFamily = .palatino
    var sans: FontFamily = .helvetica
    var mono: FontFamily = .menlo

    /// Which family body prose is set in; headings and furniture follow from it.
    var bodyFamily: FontFamily = .palatino
    var headingFamily: FontFamily = .palatino
    var furnitureFamily: FontFamily = .helvetica

    var bodySize: CGFloat = 11.5
    var leading: CGFloat = 1.42
    var codeSize: CGFloat = 8.6
    var captionSize: CGFloat = 8.4
    var footnoteSize: CGFloat = 7.8
    var furnitureSize: CGFloat = 8.0
    var quoteSize: CGFloat = 10.6

    /// Heading point size by level: 0 is the chapter opener.
    var headingSizes: [CGFloat] = [23, 15.5, 12.8, 11.6]
    var justified: Bool = true
    var hyphenate: Bool = true
    var paragraphIndent: CGFloat = 16
    var paragraphSpacing: CGFloat = 0

    var accent: CGColor = CGColor(red: 0.42, green: 0.20, blue: 0.13, alpha: 1)
    var ink: CGColor = CGColor(gray: 0.10, alpha: 1)
    var faintInk: CGColor = CGColor(gray: 0.42, alpha: 1)
    var rule: CGColor = CGColor(gray: 0.72, alpha: 1)
    var codeBackground: CGColor = CGColor(gray: 0.955, alpha: 1)
    var calloutBackground: CGColor = CGColor(red: 0.98, green: 0.965, blue: 0.92, alpha: 1)

    /// Uppercased running header, the way most trade books set it.
    var headerUppercased: Bool = true
    /// Trade books drop the head on a chapter's opening page; journals and
    /// manuals print it on every page. Both conventions are worth testing.
    var headOnOpenings: Bool = false

    func headingSize(_ level: Int) -> CGFloat {
        headingSizes[min(max(level, 0), headingSizes.count - 1)]
    }

    var textWidth: CGFloat { pageSize.width - marginInner - marginOuter }
    var columnWidth: CGFloat {
        (textWidth - columnGap * CGFloat(columns - 1)) / CGFloat(columns)
    }
    var textHeight: CGFloat { pageSize.height - marginTop - marginBottom }
    var lineHeight: CGFloat { (bodySize * leading).rounded() }
}

extension CGSize {
    static let letter = CGSize(width: 612, height: 792)
    static let a4 = CGSize(width: 595, height: 842)
    static let digest = CGSize(width: 540, height: 720)
}

// MARK: - Presets

extension Theme {
    /// Trade non-fiction: generous serif page, one column, warm rust accent.
    static let literary = Theme(
        pageSize: .digest, marginTop: 76, marginBottom: 72, marginInner: 74, marginOuter: 74,
        serif: .palatino, bodyFamily: .palatino, headingFamily: .palatino,
        bodySize: 11.6, leading: 1.46,
        headingSizes: [22, 14.8, 12.4, 11.8],
        accent: CGColor(red: 0.45, green: 0.19, blue: 0.11, alpha: 1)
    )

    /// Software manual: sans body, tight leading, cool accent, wide measure so
    /// code listings fit without wrapping.
    static let technical = Theme(
        pageSize: .letter, marginTop: 80, marginBottom: 74, marginInner: 78, marginOuter: 92,
        bodyFamily: .helvetica, headingFamily: .helvetica, furnitureFamily: .helvetica,
        bodySize: 10.4, leading: 1.44, codeSize: 8.4,
        headingSizes: [21, 15, 12.2, 10.9],
        justified: false, paragraphIndent: 0, paragraphSpacing: 7,
        accent: CGColor(red: 0.08, green: 0.36, blue: 0.55, alpha: 1),
        codeBackground: CGColor(red: 0.965, green: 0.972, blue: 0.98, alpha: 1),
        calloutBackground: CGColor(red: 0.93, green: 0.955, blue: 0.975, alpha: 1),
        headOnOpenings: true
    )

    /// Journal article: A4, two columns, 9.6pt Times, numbered sections.
    static let academic = Theme(
        pageSize: .a4, marginTop: 74, marginBottom: 70, marginInner: 62, marginOuter: 62,
        columns: 2, columnGap: 20,
        serif: .times, bodyFamily: .times, headingFamily: .times, furnitureFamily: .times,
        bodySize: 9.6, leading: 1.30, codeSize: 7.6, captionSize: 7.8, footnoteSize: 7.2,
        quoteSize: 9.0,
        headingSizes: [15.5, 11.4, 10.0, 9.6],
        paragraphIndent: 12,
        accent: CGColor(gray: 0.18, alpha: 1),
        codeBackground: CGColor(gray: 0.94, alpha: 1),
        calloutBackground: CGColor(gray: 0.945, alpha: 1),
        headOnOpenings: true
    )

    /// Field guide: square-ish page, big figures, green accent.
    static let fieldGuide = Theme(
        pageSize: CGSize(width: 576, height: 720),
        marginTop: 72, marginBottom: 68, marginInner: 66, marginOuter: 66,
        serif: .charter, bodyFamily: .charter, headingFamily: .helvetica,
        bodySize: 11.0, leading: 1.44, captionSize: 8.2,
        headingSizes: [20, 14.2, 11.8, 11.0],
        justified: true, paragraphIndent: 14,
        accent: CGColor(red: 0.13, green: 0.37, blue: 0.24, alpha: 1),
        calloutBackground: CGColor(red: 0.94, green: 0.965, blue: 0.94, alpha: 1)
    )
}

// MARK: - Fonts

/// A family named by PostScript candidates per style, resolved against what the
/// machine actually has so a missing face degrades to a sibling rather than
/// silently becoming Helvetica.
struct FontFamily {
    var regular: [String]
    var bold: [String]
    var italic: [String]
    var boldItalic: [String]

    static let palatino = FontFamily(
        regular: ["Palatino-Roman", "IowanOldStyle-Roman", "Georgia", "Times New Roman"],
        bold: ["Palatino-Bold", "IowanOldStyle-Bold", "Georgia-Bold"],
        italic: ["Palatino-Italic", "IowanOldStyle-Italic", "Georgia-Italic"],
        boldItalic: ["Palatino-BoldItalic", "IowanOldStyle-BoldItalic", "Georgia-BoldItalic"])

    static let times = FontFamily(
        regular: ["TimesNewRomanPSMT", "Times-Roman", "Georgia"],
        bold: ["TimesNewRomanPS-BoldMT", "Times-Bold", "Georgia-Bold"],
        italic: ["TimesNewRomanPS-ItalicMT", "Times-Italic", "Georgia-Italic"],
        boldItalic: ["TimesNewRomanPS-BoldItalicMT", "Times-BoldItalic", "Georgia-BoldItalic"])

    static let charter = FontFamily(
        regular: ["Charter-Roman", "Charter", "Palatino-Roman", "Georgia"],
        bold: ["Charter-Black", "Charter-Bold", "Palatino-Bold", "Georgia-Bold"],
        italic: ["Charter-Italic", "Palatino-Italic", "Georgia-Italic"],
        boldItalic: ["Charter-BlackItalic", "Charter-BoldItalic", "Palatino-BoldItalic"])

    static let helvetica = FontFamily(
        regular: ["HelveticaNeue", "Helvetica", "ArialMT"],
        bold: ["HelveticaNeue-Bold", "Helvetica-Bold", "Arial-BoldMT"],
        italic: ["HelveticaNeue-Italic", "Helvetica-Oblique", "Arial-ItalicMT"],
        boldItalic: ["HelveticaNeue-BoldItalic", "Helvetica-BoldOblique"])

    static let menlo = FontFamily(
        regular: ["Menlo-Regular", "SFMono-Regular", "Courier"],
        bold: ["Menlo-Bold", "SFMono-Bold", "Courier-Bold"],
        italic: ["Menlo-Italic", "SFMono-RegularItalic", "Courier-Oblique"],
        boldItalic: ["Menlo-BoldItalic", "Courier-BoldOblique"])
}

struct FontStyle: OptionSet, Hashable {
    let rawValue: Int
    static let bold = FontStyle(rawValue: 1)
    static let italic = FontStyle(rawValue: 2)
}

enum Fonts {
    private static let available: Set<String> = {
        let names = CTFontManagerCopyAvailablePostScriptNames() as? [String] ?? []
        return Set(names)
    }()

    private static var cache: [String: CTFont] = [:]

    static func font(_ family: FontFamily, _ style: FontStyle, _ size: CGFloat) -> CTFont {
        let candidates: [String]
        switch (style.contains(.bold), style.contains(.italic)) {
        case (true, true): candidates = family.boldItalic + family.bold + family.regular
        case (true, false): candidates = family.bold + family.regular
        case (false, true): candidates = family.italic + family.regular
        case (false, false): candidates = family.regular
        }
        let name = candidates.first(where: available.contains) ?? candidates.last ?? "Helvetica"
        let key = "\(name)|\(size)"
        if let hit = cache[key] { return hit }
        let font = CTFontCreateWithName(name as CFString, size, nil)
        cache[key] = font
        return font
    }
}
