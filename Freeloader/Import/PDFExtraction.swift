import Foundation
import PDFKit
#if canImport(AppKit)
import AppKit
private typealias PlatformFont = NSFont
#else
import UIKit
private typealias PlatformFont = UIFont
#endif

// Pure extraction + structuring pipeline (no SwiftUI/SwiftData) so it can be
// exercised from a command-line harness against real PDFs.
//
// Structuring is heuristics-only for now; the LLM structure pass (ticket 07)
// will refine chapter/section boundaries using the same heading candidates.

enum PDFImportError: LocalizedError {
    case cannotOpen
    case locked
    case scannedOrEmpty

    /// Each message names the problem and then the next move.
    ///
    /// These strings are the entire failure surface — they land on the
    /// preparation card and nowhere else, so a sentence that only diagnoses
    /// leaves the reader holding a file they now know is unusable and no idea
    /// what to do about it. Both recoverable cases have a real, boring fix that
    /// takes about a minute in software already on the machine, so the fix is
    /// the message. Named menu paths rather than "convert it": a reader who
    /// knew the term would not have needed telling.
    var errorDescription: String? {
        switch self {
        case .cannotOpen:
            "This file isn’t a PDF Freeloader can read. If it opens in Preview, use File ▸ Export as PDF and import that copy instead."
        case .locked:
            "This PDF is password-protected. Open it in Preview, enter the password, then choose File ▸ Export as PDF to save a copy without one — that copy will import."
        case .scannedOrEmpty:
            "This PDF is pictures of pages, with no text behind them to read. Run text recognition over it first — Preview’s Text Recognition, or Acrobat — and import the result."
        }
    }
}

struct ExtractedLine {
    var text: String
    var size: CGFloat
    var bold: Bool
    var mono: Bool
    var italic: Bool
    var page: Int
    /// The line's box on the page, in PDF user space (origin bottom-left).
    /// This is the signal every furniture, column, footnote and paragraph
    /// decision is made from — see `linesFrom`. `.null` means the line came
    /// from a page whose geometry could not be read, and every rule that
    /// depends on it must fall back to the text-only heuristics.
    var frame: CGRect = .null
    /// Index of the text column this line belongs to, left to right. Single
    /// column books are all zero.
    var column: Int = 0
    /// True for lines in the note band at the foot of a column. They are
    /// content, so they are kept — but they are lifted out of the body flow,
    /// because a note set at the foot of the page belongs after the prose, not
    /// spliced into the middle of the sentence that referenced it.
    var isFootnote: Bool = false

    var hasGeometry: Bool { !frame.isNull }
}

struct ExtractedDocument {
    var title: String?
    var author: String?
    var pageCount: Int
    var lines: [ExtractedLine]
}

// MARK: - Content blocks (ticket 20, extraction half)
//
// `BookSection` grows from a flat text blob into an ordered sequence of
// typed blocks. Taxonomy settled on: paragraph (default), bulletList /
// numberedList (item boundaries preserved, not reflowed together), box
// (heuristic-detected callouts/sidebars — Tips, warnings), quote (indented
// italic runs — epigraphs), code (mono-font line runs, no reflow). `caption`
// and `table` are placeholder cases carried in the taxonomy now per the
// ticket's decision so the model doesn't need to churn again when figure/
// table handling is eventually built; nothing in this pipeline produces them
// yet (detection absent, exactly as scoped).

enum ContentBlockKind: String, Codable, CaseIterable, Hashable, Sendable {
    case paragraph
    case bulletList
    case numberedList
    case box
    case quote
    case code
    case caption
    case table
}

/// One item within a block: a list entry (marker + text), a code line
/// (marker nil, text verbatim with indentation preserved), or a paragraph/
/// quote/box chunk (marker nil).
struct ContentBlockItem: Codable, Hashable, Sendable {
    var marker: String?
    var text: String
}

struct ContentBlock: Codable, Hashable, Sendable {
    var kind: ContentBlockKind
    var items: [ContentBlockItem]
    /// The block's short attached caption, whose meaning is relative to
    /// `kind`. For `.box` it is the callout header sniffed from the run's
    /// first line ("Tip", "Warning", …), nil when the box was detected purely
    /// by font offset. For `.quote` it is the citation (ticket 32) — reused
    /// rather than given its own field because it renders the same way, flows
    /// through `BuiltBlock.label` untouched, and an optional field that
    /// already exists costs nothing to store in an existing book.
    var label: String?
}

extension ContentBlock {
    /// Backward-compatible flat text for consumers that haven't adopted
    /// typed blocks yet (bionic paragraph builder in ChapterBuilder, which
    /// still splits `BookSection.text` on "\n\n"; ContextAssembler's word-
    /// index excerpting). Mirrors ticket 06's plain paragraph-join so
    /// rendering is unchanged until the rendering half of ticket 20 lands:
    /// each block becomes one "\n\n"-separated chunk; list items keep their
    /// markers and are newline-joined within the chunk; code lines are
    /// newline-joined verbatim (no reflow, indentation preserved).
    static func flatten(_ blocks: [ContentBlock]) -> String {
        blocks.map { block -> String in
            switch block.kind {
            case .bulletList, .numberedList:
                return block.items.map { item in
                    [item.marker, item.text].compactMap { $0 }.joined(separator: " ")
                }.joined(separator: "\n")
            case .code:
                return block.items.map(\.text).joined(separator: "\n")
            case .box:
                let body = block.items.map(\.text).joined(separator: "\n\n")
                if let label = block.label { return label + "\n" + body }
                return body
            case .quote:
                // The citation travels with the quote (ticket 32) so wiki
                // generation and Define/Explain see "— King Lear 1.4" rather
                // than an unattributed line of Shakespeare.
                let body = block.items.map(\.text).joined(separator: "\n\n")
                if let attribution = block.label { return body + "\n— " + attribution }
                return body
            case .paragraph, .caption, .table:
                return block.items.map(\.text).joined(separator: "\n\n")
            }
        }.filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// Word count over the same tokens `flatten` would emit, WITHOUT building
    /// the joined string (ticket 27).
    ///
    /// `flatten` on a whole book is a large allocation — every section's text
    /// copied into one buffer — and three callers wanted only a *count* from
    /// it: the chapter snapshot on the reading path, the resume modal's
    /// progress estimate, and the wiki's eligibility gate. Counting
    /// whitespace-delimited runs in place gives the same number for a
    /// negligible fraction of the cost. Markers and box labels are counted
    /// because `flatten` includes them, so the two agree.
    static func approxWordCount(_ blocks: [ContentBlock]) -> Int {
        var total = 0
        for block in blocks {
            if block.kind == .box, let label = block.label {
                total += wordCount(label)
            }
            for item in block.items {
                if let marker = item.marker,
                   block.kind == .bulletList || block.kind == .numberedList {
                    total += wordCount(marker)
                }
                total += wordCount(item.text)
            }
        }
        return total
    }

    private static func wordCount(_ s: String) -> Int {
        var count = 0
        var inWord = false
        for scalar in s.unicodeScalars {
            if CharacterSet.whitespacesAndNewlines.contains(scalar) {
                inWord = false
            } else if !inWord {
                inWord = true
                count += 1
            }
        }
        return count
    }
}

struct StructuredSection {
    var title: String?
    var blocks: [ContentBlock]
}

struct StructuredChapter {
    var title: String
    var sections: [StructuredSection]
}

struct StructuredBook {
    var title: String
    var author: String?
    var chapters: [StructuredChapter]
    var diagnostics: [String]
}

enum PDFExtraction {

    // MARK: - Extraction

    static func extract(url: URL) throws -> ExtractedDocument {
        guard let doc = PDFDocument(url: url) else { throw PDFImportError.cannotOpen }
        if doc.isLocked { throw PDFImportError.locked }

        // Ticket 38: the same file opened a second way, for the font styles
        // `attributedString` refuses to report. See `PDFFontScan` — PDFKit can
        // only name fonts that are INSTALLED, so a book's embedded
        // `Bookman-LightItalic` comes back as `Helvetica`, and every italic and
        // monospace run in the book reads as plain body text.
        let cgDoc = CGPDFDocument(url as CFURL)

        var lines: [ExtractedLine] = []
        var charsPerPage: [Int] = []
        var styledPages = 0
        for p in 0..<doc.pageCount {
            // The one place a long import is actually interruptible. Everything
            // above is setup and everything below is arithmetic; on a 500-page
            // book this loop *is* the wait, so a Cancel that only gets checked
            // after it finishes is a Cancel the reader never feels.
            try Task.checkCancellation()
            guard let page = doc.page(at: p) else { continue }
            let attr = page.attributedString ?? NSAttributedString()
            charsPerPage.append(attr.length)
            // CGPDF pages are 1-based where PDFKit's are 0-based.
            let faces = cgDoc?.page(at: p + 1).flatMap {
                PDFFontScan.faces(page: $0, kitText: attr.string)
            }
            if faces != nil { styledPages += 1 }
            lines.append(contentsOf: linesFrom(attr, pdfPage: page, page: p, faces: faces))
        }
        if doc.pageCount > 0 {
            let percent = styledPages * 100 / doc.pageCount
            print("[import] font scan: \(styledPages)/\(doc.pageCount) pages styled (\(percent)%)")
        }

        let sorted = charsPerPage.sorted()
        let medianChars = sorted.isEmpty ? 0 : sorted[sorted.count / 2]
        guard medianChars >= 200 else { throw PDFImportError.scannedOrEmpty }

        let attrs = doc.documentAttributes
        let title = (attrs?[PDFDocumentAttribute.titleAttribute] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let author = (attrs?[PDFDocumentAttribute.authorAttribute] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return ExtractedDocument(
            title: (title?.isEmpty == false) ? title : nil,
            author: (author?.isEmpty == false) ? author : nil,
            pageCount: doc.pageCount,
            lines: lines
        )
    }

    private struct RunStyle: Hashable {
        var size: CGFloat
        var bold: Bool
        var mono: Bool
        var italic: Bool
    }

    /// - Parameter faces: ticket 38's per-character styles read from the PDF
    ///   itself, or nil when that page could not be aligned confidently. When
    ///   nil this falls back to PDFKit's own traits — which is the pre-ticket-38
    ///   behaviour, and on most books means "no italics, no monospace, ever".
    private static func linesFrom(
        _ attr: NSAttributedString, pdfPage: PDFPage, page: Int, faces: [PDFFace]? = nil
    ) -> [ExtractedLine] {
        // Geometry first. `selectionsByLine()` returns the same text
        // `attributedString` does — verified byte-for-byte across all four
        // fixture books, 94 pages — but partitioned into lines that each carry
        // a box. Those boxes are what let us tell a running head from a
        // heading, a footnote from body prose, and a left column from a right
        // one, none of which the text alone can distinguish.
        if let boxed = geometricLines(attr, pdfPage: pdfPage, page: page, faces: faces) {
            return boxed
        }
        return flowLines(attr, page: page, faces: faces)
    }

    /// The pre-geometry path: split on newlines, no boxes. Kept as the fallback
    /// for any page whose selection geometry cannot be read or cannot be
    /// aligned to the attributed string — better a book with weaker structure
    /// than no book at all.
    private static func flowLines(
        _ attr: NSAttributedString, page: Int, faces: [PDFFace]? = nil
    ) -> [ExtractedLine] {
        var result: [ExtractedLine] = []
        var current = ""
        var styleChars: [RunStyle: Int] = [:]

        func flush() {
            let styles = styleChars
            let dominant = styles.max { $0.value < $1.value }?.key
                ?? RunStyle(size: 12, bold: false, mono: false, italic: false)
            // Mono lines (code) keep their raw spacing — it's the only
            // indentation signal PDFKit gives us, since `attributedString`
            // exposes no run geometry to measure real x-offsets.
            let text = normalize(current, preserveIndentation: dominant.mono)
            current = ""
            styleChars = [:]
            guard !text.isEmpty else { return }
            result.append(ExtractedLine(
                text: text, size: dominant.size, bold: dominant.bold,
                mono: dominant.mono, italic: dominant.italic, page: page
            ))
        }

        let full = attr.string as NSString
        attr.enumerateAttribute(.font, in: NSRange(location: 0, length: attr.length)) { value, range, _ in
            let font = value as? PlatformFont
            // PDFKit still owns the SIZE — it is the signal every heading
            // heuristic is tuned against, and it is the one it gets right.
            // Ticket 38's scan owns italic/mono/bold, because those are the ones
            // PDFKit cannot see at all.
            let size = font?.pointSize ?? 12
            let kitBold = isBold(font), kitMono = isMono(font), kitItalic = isItalic(font)

            // `faces` is indexed by UTF-16 offset, the same space NSRange uses.
            var offset = range.location
            for character in full.substring(with: range) {
                let face = faces.flatMap { $0.indices.contains(offset) ? $0[offset] : nil }
                offset += character.utf16.count
                if character == "\n" || character == "\r" { flush(); continue }
                let style = RunStyle(
                    size: size,
                    bold: face?.bold ?? kitBold,
                    mono: face?.mono ?? kitMono,
                    italic: face?.italic ?? kitItalic
                )
                current.append(character)
                styleChars[style, default: 0] += 1
            }
        }
        flush()
        return result
    }

    // MARK: - Geometry

    /// Per-UTF-16-offset styles for a page, so a line's dominant style is a
    /// lookup rather than a re-walk of the font runs.
    private static func styleTable(_ attr: NSAttributedString, faces: [PDFFace]?) -> [RunStyle] {
        var table = [RunStyle](
            repeating: RunStyle(size: 12, bold: false, mono: false, italic: false),
            count: attr.length
        )
        attr.enumerateAttribute(.font, in: NSRange(location: 0, length: attr.length)) { value, range, _ in
            let font = value as? PlatformFont
            // PDFKit still owns the SIZE — it is the signal every heading
            // heuristic is tuned against, and it is the one it gets right.
            // Ticket 38's scan owns italic/mono/bold, because those are the
            // ones PDFKit cannot see at all.
            let size = font?.pointSize ?? 12
            let kitBold = isBold(font), kitMono = isMono(font), kitItalic = isItalic(font)
            for offset in range.location..<(range.location + range.length) {
                let face = faces.flatMap { $0.indices.contains(offset) ? $0[offset] : nil }
                table[offset] = RunStyle(
                    size: size,
                    bold: face?.bold ?? kitBold,
                    mono: face?.mono ?? kitMono,
                    italic: face?.italic ?? kitItalic
                )
            }
        }
        return table
    }

    private static func isWhitespace(_ unit: UTF16.CodeUnit) -> Bool {
        unit == 0x20 || unit == 0x09 || unit == 0x0A || unit == 0x0D || unit == 0xA0
    }

    /// Lines with boxes, in reading order. Returns nil — meaning "use the
    /// text-only fallback" — when the page has no selectable geometry, or when
    /// the by-line text cannot be walked against the attributed string. The
    /// alignment is strict on purpose: a silently misaligned style table would
    /// put italics and monospace on the wrong words, which is worse than the
    /// weaker structure the fallback produces.
    private static func geometricLines(
        _ attr: NSAttributedString, pdfPage: PDFPage, page: Int, faces: [PDFFace]?
    ) -> [ExtractedLine]? {
        let media = pdfPage.bounds(for: .mediaBox)
        guard media.width > 0,
              let selection = pdfPage.selection(for: media) else { return nil }
        let lineSelections = selection.selectionsByLine()
        guard !lineSelections.isEmpty else { return nil }

        let styles = styleTable(attr, faces: faces)
        let full = Array(attr.string.utf16)
        var cursor = 0
        var result: [ExtractedLine] = []

        for lineSelection in lineSelections {
            let units = Array((lineSelection.string ?? "").utf16)
            var first = -1, last = -1
            for unit in units where !isWhitespace(unit) {
                while cursor < full.count, isWhitespace(full[cursor]) { cursor += 1 }
                guard cursor < full.count, full[cursor] == unit else { return nil }
                if first < 0 { first = cursor }
                last = cursor
                cursor += 1
            }
            guard first >= 0 else { continue }

            var counts: [RunStyle: Int] = [:]
            for offset in first...last where styles.indices.contains(offset) {
                counts[styles[offset], default: 0] += 1
            }
            let dominant = counts.max { $0.value < $1.value }?.key
                ?? RunStyle(size: 12, bold: false, mono: false, italic: false)
            // Indentation for code now comes from the line's x-offset, not from
            // whatever spaces survived in the text, so `preserveIndentation` is
            // no longer the only signal — see `codeIndent(for:)`.
            let text = normalize(lineSelection.string ?? "", preserveIndentation: dominant.mono)
            guard !text.isEmpty else { continue }

            result.append(ExtractedLine(
                text: text, size: dominant.size, bold: dominant.bold,
                mono: dominant.mono, italic: dominant.italic, page: page,
                frame: lineSelection.bounds(for: pdfPage)
            ))
        }
        guard !result.isEmpty else { return nil }
        return readingOrder(markFootnotes(result), pageWidth: media.width)
    }

    /// A footnote band is small type at the foot of a column, below the last
    /// line set at body size. That is exactly how a press sets one, and unlike
    /// "is it smaller than the body?" on its own it does not swallow captions,
    /// small caps or a chapter's opening line.
    private static func markFootnotes(_ lines: [ExtractedLine]) -> [ExtractedLine] {
        var weight: [CGFloat: Int] = [:]
        for line in lines { weight[(line.size * 2).rounded() / 2, default: 0] += line.text.count }
        guard let modal = weight.max(by: { $0.value < $1.value })?.key else { return lines }

        var lines = lines
        // Columns are not assigned yet, so band by x-origin: lines starting at
        // roughly the same left edge belong to the same measure.
        let columnKey = { (line: ExtractedLine) in (line.frame.minX / 40).rounded() }
        var lastBodyY: [CGFloat: CGFloat] = [:]
        for line in lines where line.size >= modal * 0.95 {
            let key = columnKey(line)
            lastBodyY[key] = min(lastBodyY[key] ?? .greatestFiniteMagnitude, line.frame.minY)
        }
        for index in lines.indices {
            let line = lines[index]
            guard line.size <= modal * 0.92 else { continue }
            // A note's continuation lines are indented past the marker, so take
            // the lowest body baseline from any nearby measure, not just this
            // line's own bucket.
            let nearby = [columnKey(line), columnKey(line) - 1, columnKey(line) + 1]
                .compactMap { lastBodyY[$0] }
            guard let floor = nearby.min(), line.frame.maxY < floor else { continue }
            lines[index].isFootnote = true
        }
        return lines
    }

    /// Two-column pages are read left column top-to-bottom, then right column —
    /// not in the order the text layer happens to store them. Full-width lines
    /// (titles, wide figures, rules) split the page into bands, and each band
    /// is ordered independently, so a spanning title stays above the columns it
    /// introduces instead of being sorted into one of them.
    private static func readingOrder(_ all: [ExtractedLine], pageWidth: CGFloat) -> [ExtractedLine] {
        // Notes come after the page's prose. Each column keeps its own stack —
        // the two stacks sit at the same height, so ordering them by y alone
        // shuffles the left column's notes into the right column's.
        let notes = all.filter(\.isFootnote).sorted {
            let leftA = $0.frame.midX < pageWidth / 2, leftB = $1.frame.midX < pageWidth / 2
            if leftA != leftB { return leftA }
            return $0.frame.maxY > $1.frame.maxY
        }
        let lines = all.filter { !$0.isFootnote }
        guard !lines.isEmpty else { return notes }
        let mid = pageWidth / 2
        let margin = pageWidth * 0.02
        func spans(_ line: ExtractedLine) -> Bool {
            line.frame.minX < mid - margin && line.frame.maxX > mid + margin
        }
        let spanning = lines.filter(spans)
        let left = lines.filter { !spans($0) && $0.frame.midX < mid }
        let right = lines.filter { !spans($0) && $0.frame.midX >= mid }

        // Two columns only when both sides carry real weight and the page is
        // not mostly full-measure text. A one-column book trips neither test.
        let sided = left.count + right.count
        let twoColumn = sided >= lines.count / 2
            && left.count >= lines.count / 5
            && right.count >= lines.count / 5
            && spanning.count <= lines.count / 4
        guard twoColumn else {
            return lines.sorted { $0.frame.maxY > $1.frame.maxY } + notes
        }

        var ordered: [ExtractedLine] = []
        var bandLeft: [ExtractedLine] = [], bandRight: [ExtractedLine] = []
        func flushBand() {
            ordered.append(contentsOf: bandLeft.sorted { $0.frame.maxY > $1.frame.maxY }
                .map { var l = $0; l.column = 0; return l })
            ordered.append(contentsOf: bandRight.sorted { $0.frame.maxY > $1.frame.maxY }
                .map { var l = $0; l.column = 1; return l })
            bandLeft.removeAll(); bandRight.removeAll()
        }
        for line in lines.sorted(by: { $0.frame.maxY > $1.frame.maxY }) {
            if spans(line) {
                flushBand()
                ordered.append(line)
            } else if line.frame.midX < mid {
                bandLeft.append(line)
            } else {
                bandRight.append(line)
            }
        }
        flushBand()
        return ordered + notes
    }

    private static let ligatures: [(String, String)] = [
        ("\u{FB00}", "ff"), ("\u{FB01}", "fi"), ("\u{FB02}", "fl"),
        ("\u{FB03}", "ffi"), ("\u{FB04}", "ffl"), ("\u{00A0}", " "),
    ]

    private static func normalize(_ raw: String, preserveIndentation: Bool = false) -> String {
        var s = raw
        for (from, to) in ligatures { s = s.replacingOccurrences(of: from, with: to) }
        if preserveIndentation {
            // Code lines: keep interior/leading spacing verbatim so nested
            // indentation survives; only strip stray carriage returns and
            // trailing whitespace.
            s = s.replacingOccurrences(of: "\r", with: "")
            while let last = s.last, last == " " || last == "\t" { s.removeLast() }
            return s
        }
        s = s.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        return s.trimmingCharacters(in: .whitespaces)
    }

    private static func isBold(_ font: PlatformFont?) -> Bool {
        guard let font else { return false }
        #if canImport(AppKit)
        if font.fontDescriptor.symbolicTraits.contains(.bold) { return true }
        #else
        if font.fontDescriptor.symbolicTraits.contains(.traitBold) { return true }
        #endif
        let name = font.fontName.lowercased()
        return name.contains("bold") || name.contains("semibold") || name.contains("heavy")
    }

    private static func isMono(_ font: PlatformFont?) -> Bool {
        guard let font else { return false }
        let name = font.fontName.lowercased()
        return name.contains("mono") || name.contains("courier")
            || name.contains("consol") || name.contains("code")
    }

    private static func isItalic(_ font: PlatformFont?) -> Bool {
        guard let font else { return false }
        #if canImport(AppKit)
        if font.fontDescriptor.symbolicTraits.contains(.italic) { return true }
        #else
        if font.fontDescriptor.symbolicTraits.contains(.traitItalic) { return true }
        #endif
        let name = font.fontName.lowercased()
        return name.contains("italic") || name.contains("oblique")
    }

    /// Indices of lines that sit in a page's top or bottom margin band —
    /// running heads and folios. A band is the outermost *row* of a page (lines
    /// sharing a y range, so a head on the left and its folio on the right come
    /// as one unit), separated from the text block by a gap several times the
    /// leading, and set no larger than body text.
    ///
    /// The bottom band is stripped only when it reads like a folio. Footnotes
    /// also sit below the text block, and they are content.
    private static func marginBandLines(_ lines: [ExtractedLine], bodySize: CGFloat) -> Set<Int> {
        var furniture = Set<Int>()
        var byPage: [Int: [Int]] = [:]
        for (index, line) in lines.enumerated() where line.hasGeometry {
            byPage[line.page, default: []].append(index)
        }

        for (_, indices) in byPage {
            guard indices.count >= 4 else { continue }
            // Group into rows: lines whose vertical extents overlap.
            let ordered = indices.sorted { lines[$0].frame.maxY > lines[$1].frame.maxY }
            var rows: [[Int]] = []
            for index in ordered {
                let frame = lines[index].frame
                if var last = rows.last,
                   let top = last.first,
                   frame.maxY > lines[top].frame.minY {
                    last.append(index)
                    rows[rows.count - 1] = last
                } else {
                    rows.append([index])
                }
            }
            guard rows.count >= 3 else { continue }

            var gaps: [CGFloat] = []
            for k in 1..<rows.count {
                let above = rows[k - 1].map { lines[$0].frame.minY }.min() ?? 0
                let below = rows[k].map { lines[$0].frame.maxY }.max() ?? 0
                if above > below { gaps.append(above - below) }
            }
            guard !gaps.isEmpty else { continue }
            let leading = gaps.sorted()[gaps.count / 2]
            let isolation = max(leading * 3, 16)

            func rowIsSmall(_ row: [Int]) -> Bool {
                row.allSatisfy { lines[$0].size <= bodySize * 1.05 }
                    && row.reduce(0) { $0 + lines[$1].text.count } <= 120
            }

            if let top = rows.first, rows.count > 1 {
                let topBottom = top.map { lines[$0].frame.minY }.min() ?? 0
                let nextTop = rows[1].map { lines[$0].frame.maxY }.max() ?? 0
                if rowIsSmall(top) && topBottom - nextTop > isolation {
                    furniture.formUnion(top)
                }
            }
            if let bottom = rows.last, rows.count > 1 {
                let bottomTop = bottom.map { lines[$0].frame.maxY }.max() ?? 0
                let prevBottom = rows[rows.count - 2].map { lines[$0].frame.minY }.min() ?? 0
                let looksLikeFolio = bottom.allSatisfy { isFolio(lines[$0].text) }
                if looksLikeFolio && rowIsSmall(bottom) && prevBottom - bottomTop > isolation {
                    furniture.formUnion(bottom)
                }
            }
        }
        return furniture
    }

    /// "7", "vii", "Page 7 of 31", "7 / 28", "7 of 17" — a page number, however
    /// the press chose to word it.
    private static func isFolio(_ text: String) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        if isPureNumber(trimmed) { return true }
        guard trimmed.count <= 24 else { return false }
        return trimmed.range(
            of: #"^(page\s*)?\d+\s*(of|/)\s*\d+$"#,
            options: [.regularExpression, .caseInsensitive]
        ) != nil
    }

    // MARK: - Structuring

    static func structure(_ doc: ExtractedDocument, fallbackTitle: String) -> StructuredBook {
        var diags: [String] = []
        let pageCount = max(doc.pageCount, 1)
        let lines = doc.lines

        // Body size: weighted mode of line font sizes.
        var sizeWeight: [CGFloat: Int] = [:]
        for l in lines { sizeWeight[(l.size * 2).rounded() / 2, default: 0] += l.text.count }
        let bodySize = sizeWeight.max { $0.value < $1.value }?.key ?? 12
        diags.append("Body font \(bodySize)pt across \(pageCount) pages, \(lines.count) raw lines")

        // Furniture: lines whose digit-normalized form repeats across many pages
        // (running headers/footers, watermarks), bare page numbers, and small
        // repeated print artifacts.
        var pagesForKey: [String: Set<Int>] = [:]
        for l in lines { pagesForKey[furnitureKey(l.text), default: []].insert(l.page) }
        let repeatThreshold = max(3, pageCount / 8)

        // Furniture by position, which is what furniture actually is. The
        // text-repetition rule cannot see a letter-spaced running head — the
        // tracking survives as literal spaces, so "T H E   F E R R I T E
        // R U N T I M E" never keys the same as itself — and on a short book
        // the threshold is never reached anyway. A head sits outside the text
        // block with a gap far larger than the leading; that is unambiguous.
        let bandFurniture = marginBandLines(lines, bodySize: bodySize)

        func isFurniture(_ index: Int, _ l: ExtractedLine) -> Bool {
            if bandFurniture.contains(index) { return true }
            // A bare number is a folio only out in the margin band. Applied to
            // the whole page it silently eats real content — a year on its own
            // line under a quote, a value in a chart, a folio in a contents
            // entry — so it is deliberately not a document-wide rule.
            if isPureNumber(l.text) && !l.hasGeometry { return true }
            guard l.text.count < 100 else { return false }
            let pages = pagesForKey[furnitureKey(l.text)]?.count ?? 0
            if pages >= repeatThreshold { return true }
            if l.size < bodySize * 0.75 && pages >= 3 && !l.hasGeometry { return true }
            return false
        }

        var kept: [ExtractedLine] = []
        var droppedCount = 0
        var blankNoticeCount = 0
        for (index, l) in lines.enumerated() {
            if isFurniture(index, l) { droppedCount += 1 }
            else if isBlankPageNotice(l.text) { blankNoticeCount += 1 }
            else { kept.append(l) }
        }
        diags.append("Stripped \(droppedCount) furniture lines (repeat threshold \(repeatThreshold) pages)")
        if blankNoticeCount > 0 {
            diags.append("Stripped \(blankNoticeCount) blank-page notices")
        }

        // Heading candidates: font-size/weight outliers vs body. Lines that are
        // mostly symbols (display math set in large fonts) don't qualify.
        func isHeading(_ l: ExtractedLine) -> Bool {
            guard !l.mono, (1...90).contains(l.text.count) else { return false }
            let nonSpace = l.text.filter { !$0.isWhitespace }
            let letters = nonSpace.filter(\.isLetter).count
            guard Double(letters) >= 0.6 * Double(max(nonSpace.count, 1)) else { return false }
            if l.size >= bodySize * 1.4 { return true }
            if l.bold && l.size >= bodySize * 1.2 { return true }
            return false
        }

        // Merge consecutive heading lines on the same page (multi-line titles,
        // chapter-number line + title line).
        enum Item {
            case heading(text: String, size: CGFloat, page: Int)
            case body(ExtractedLine)
        }
        // A numbered heading ("2.1 Models …") starts a fresh heading even when
        // adjacent to the chapter title above it.
        let numberedHeading = #"^\d+(\.\d+)+\s"#
        var items: [Item] = []
        for l in kept {
            if isHeading(l) {
                if case .heading(let t, let s, let p)? = items.last, p == l.page,
                   abs(s - l.size) <= max(s, l.size) * 0.35,
                   l.text.range(of: numberedHeading, options: .regularExpression) == nil {
                    items[items.count - 1] = .heading(
                        text: joinHeading(t, l.text), size: max(s, l.size), page: p
                    )
                } else {
                    items.append(.heading(text: l.text, size: l.size, page: l.page))
                }
            } else {
                items.append(.body(l))
            }
        }

        let headingIdx = items.indices.filter {
            if case .heading = items[$0] { return true } else { return false }
        }
        diags.append("\(headingIdx.count) heading candidates")

        // Chapter tier: explicit "Chapter N"/"Part N" style headings when
        // present; otherwise the largest font tier among candidates.
        func headingText(_ i: Int) -> String {
            if case .heading(let t, _, _) = items[i] { return t } else { return "" }
        }
        func headingSize(_ i: Int) -> CGFloat {
            if case .heading(_, let s, _) = items[i] { return s } else { return 0 }
        }

        let chapterPattern = #"^(chapter|part|appendix)\b[\s\d]"#
        var chapterIdx = Set(headingIdx.filter {
            headingText($0).range(of: chapterPattern, options: [.regularExpression, .caseInsensitive]) != nil
        })
        if chapterIdx.count < 2 {
            let maxSize = headingIdx.map(headingSize).max() ?? 0
            let top = headingIdx.filter { headingSize($0) >= maxSize - 1 }
            if (2...60).contains(top.count) {
                chapterIdx = Set(top)
            } else if (2...60).contains(headingIdx.count) {
                chapterIdx = Set(headingIdx)   // flat: every heading starts a chapter
            } else {
                chapterIdx = []
            }
        }
        diags.append("\(chapterIdx.count) chapter headings")

        // Median body-line length drives paragraph-break detection.
        let bodyLens = kept.filter { !isHeading($0) && $0.text.count > 15 }
            .map { $0.text.count }.sorted()
        let medianLen = bodyLens.isEmpty ? 60 : bodyLens[bodyLens.count / 2]

        // Assemble Chapter → Section → typed blocks.
        var chapters: [StructuredChapter] = []
        var currentChapter = StructuredChapter(title: "Front Matter", sections: [])
        var currentSection = StructuredSection(title: nil, blocks: [])
        var buffer: [ExtractedLine] = []

        func closeSection(nextTitle: String? = nil) {
            currentSection.blocks.append(contentsOf: blockify(buffer, bodySize: bodySize, medianLen: medianLen))
            buffer = []
            if !currentSection.blocks.isEmpty || currentSection.title != nil {
                currentChapter.sections.append(currentSection)
            }
            currentSection = StructuredSection(title: nextTitle, blocks: [])
        }
        func closeChapter(nextTitle: String? = nil) {
            closeSection()
            if !currentChapter.sections.isEmpty {
                chapters.append(currentChapter)
            }
            currentChapter = StructuredChapter(title: nextTitle ?? "", sections: [])
        }

        // A bare "Chapter N" label absorbs the heading right after it — that's
        // the chapter's real title, not its first section.
        let bareLabel = #"^(chapter|part|appendix)\b[\s\d]*$"#
        var skip = Set<Int>()
        var i = 0
        while i < items.count {
            defer { i += 1 }
            guard !skip.contains(i) else { continue }
            switch items[i] {
            case .body(let l):
                buffer.append(l)
            case .heading(var t, _, _):
                if chapterIdx.contains(i) {
                    if t.range(of: bareLabel, options: [.regularExpression, .caseInsensitive]) != nil,
                       i + 1 < items.count, !chapterIdx.contains(i + 1),
                       case .heading(let next, _, _) = items[i + 1] {
                        t += " · " + next
                        skip.insert(i + 1)
                    }
                    closeChapter(nextTitle: t)
                } else {
                    closeSection(nextTitle: t)
                }
            }
        }
        closeChapter()

        let title = doc.title ?? fallbackTitle
        if chapters.count == 1, chapters[0].title == "Front Matter" {
            chapters[0].title = title
        }
        let allBlocks = chapters.flatMap(\.sections).flatMap(\.blocks)
        let words = allBlocks.flatMap(\.items)
            .reduce(0) { $0 + $1.text.split(separator: " ").count }
        diags.append("\(chapters.count) chapters, \(chapters.map(\.sections.count).reduce(0, +)) sections, ~\(words) words")

        var blockCounts: [ContentBlockKind: Int] = [:]
        for b in allBlocks { blockCounts[b.kind, default: 0] += 1 }
        let histogram = ContentBlockKind.allCases
            .map { "\($0.rawValue)=\(blockCounts[$0] ?? 0)" }
            .joined(separator: ", ")
        diags.append("Block histogram: \(histogram)")

        return StructuredBook(title: title, author: doc.author, chapters: chapters, diagnostics: diags)
    }

    // MARK: - Helpers

    /// Join two lines of one heading, repairing a hyphenated break: lowercase
    /// continuation means a soft break ("Vari- ables" → "Variables"); uppercase
    /// keeps the compound's hyphen ("Discrete- State" → "Discrete-State").
    private static func joinHeading(_ a: String, _ b: String) -> String {
        guard a.hasSuffix("-"), let first = b.first, first.isLetter else {
            return a + " " + b
        }
        guard first.isLowercase else { return a + b }
        return keepsHyphen(a, b) ? a + b : String(a.dropLast()) + b
    }

    /// Is this a word in its own right? Used to tell a real hyphen from one the
    /// hyphenator inserted at a line break.
    private static let wordCache = NSCache<NSString, NSNumber>()
    private static func isStandaloneWord(_ candidate: String) -> Bool {
        let word = candidate.trimmingCharacters(in: CharacterSet.letters.inverted)
        guard word.count >= 3, word.allSatisfy(\.isLetter) else { return false }
        let key = word.lowercased() as NSString
        if let cached = wordCache.object(forKey: key) { return cached.boolValue }
        #if canImport(AppKit)
        let misspelled = NSSpellChecker.shared.checkSpelling(of: key as String, startingAt: 0)
        let known = misspelled.location == NSNotFound
        #else
        let checker = UITextChecker()
        let range = NSRange(location: 0, length: (key as String).utf16.count)
        let known = checker.rangeOfMisspelledWord(
            in: key as String, range: range, startingAt: 0, wrap: false, language: "en"
        ).location == NSNotFound
        #endif
        wordCache.setObject(NSNumber(value: known), forKey: key)
        return known
    }

    /// Should the hyphen at a line break survive the join?
    ///
    /// A press hyphenates to fill a line, so most line-final hyphens are
    /// scaffolding and must go — "mea-surement" is one word. But a hyphen that
    /// was already in the word lands at a line break too, and dropping it turns
    /// "waist-high" into "waisthigh" and "sand-gravel" into "sandgravel".
    ///
    /// Spelling the joined form is not enough on its own: "reharmonised" is not
    /// in the dictionary and would keep a hyphen it never had. What separates
    /// the two cases is whether *both halves stand alone* — "waist" and "high"
    /// do, "rehar" and "monised" do not.
    private static func keepsHyphen(_ head: String, _ tail: String) -> Bool {
        guard let lastWord = head.dropLast().split(separator: " ").last,
              let firstWord = tail.split(separator: " ").first else { return false }
        return isStandaloneWord(String(lastWord)) && isStandaloneWord(String(firstWord))
    }

    private static func furnitureKey(_ text: String) -> String {
        text.lowercased()
            .replacingOccurrences(of: #"\d+"#, with: "#", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
    }

    /// "This page intentionally left blank" and its cousins. Print padding for
    /// signature counts — it says the page is empty, so honouring it means not
    /// drawing it. Rarely repeats often enough for the furniture heuristic to
    /// catch, so it gets its own test.
    static func isBlankPageNotice(_ text: String) -> Bool {
        let words = text.lowercased()
            .components(separatedBy: CharacterSet.letters.inverted)
            .filter { !$0.isEmpty }
        // Short standalone line only — never swallow a sentence that happens to
        // discuss the convention.
        guard (3...8).contains(words.count) else { return false }
        let normalized = words.joined(separator: " ")
        guard normalized.contains("left blank") || normalized.contains("blank page") else {
            return false
        }
        return normalized.contains("intentional") || normalized.contains("deliberate")
    }

    private static func isPureNumber(_ text: String) -> Bool {
        text.range(of: #"^([0-9]+|[ivxlcdm]+)$"#, options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// Merge lines into paragraphs: repair hyphenated breaks, break on
    /// sentence-final short lines (no geometry available from PDFKit).
    private static func reflow(_ lines: [ExtractedLine], medianLen: Int) -> [String] {
        var paragraphs: [String] = []
        var current = ""
        let shortLine = Int(Double(medianLen) * 0.8)

        for line in lines {
            let t = line.text
            if current.isEmpty {
                current = t
            } else if current.hasSuffix("-"), let first = t.first, first.isLowercase {
                // Either way the two halves are one word and close up; the only
                // question is whether the hyphen belongs to it.
                if !keepsHyphen(current, t) { current.removeLast() }
                current += t
            } else {
                current += " " + t
            }
            let endsSentence = t.last.map { ".!?:\u{201D}\")".contains($0) } ?? false
            if endsSentence && t.count < shortLine {
                paragraphs.append(current)
                current = ""
            }
        }
        if !current.isEmpty { paragraphs.append(current) }
        return paragraphs
    }

    // MARK: - Block detection (ticket 20)

    private static let bulletPrefixPattern = #"^[•◦▪‣●∙–]\s+"#
    private static let numberedPrefixPattern = #"^\d+[.)]\s+"#
    // Lowercase only ("a)", "b)") — an uppercase single letter + "." at line
    // start is far more often a name initial ("T. Giang") or an abbreviation
    // than a lettered sub-item; verified against *The Pragmatic Programmer*'s
    // acknowledgments/credits pages, which false-positived on the wider
    // pattern (recorded as a known remaining misfire in the ticket).
    private static let letteredPrefixPattern = #"^[a-z][.)]\s+"#

    /// Leading bullet glyph / `1.` / `1)` / `a)` marker, if the line starts
    /// with one. Numbered-heading lines ("2.1 Models") don't collide — that
    /// pattern requires two dotted number groups, this requires exactly one.
    private static func listMarker(_ text: String) -> (marker: String, numbered: Bool)? {
        if let r = text.range(of: bulletPrefixPattern, options: .regularExpression) {
            return (String(text[..<r.upperBound]).trimmingCharacters(in: .whitespaces), false)
        }
        if let r = text.range(of: numberedPrefixPattern, options: .regularExpression) {
            return (String(text[..<r.upperBound]).trimmingCharacters(in: .whitespaces), true)
        }
        if let r = text.range(of: letteredPrefixPattern, options: .regularExpression) {
            return (String(text[..<r.upperBound]).trimmingCharacters(in: .whitespaces), true)
        }
        return nil
    }

    private static let boxLabelPattern =
        #"^(tip|note|warning|caution|important|sidebar|remember|key point|challenge|exercise)\b"#

    /// A short first line reading like a callout header ("Tip", "Warning …").
    private static func boxLabel(_ line: ExtractedLine) -> String? {
        guard line.text.count < 40 else { return nil }
        guard line.text.range(of: boxLabelPattern, options: [.regularExpression, .caseInsensitive]) != nil
        else { return nil }
        return line.text
    }

    /// A paragraph-shaped run whose font sits in a consistent, distinct
    /// offset from body text — smaller-set sidebar copy, or a bold-but-not-
    /// heading-sized run. The closest signal PDFKit gives us to "this is a
    /// visually distinct box" without border/position geometry.
    private static func isBoxCandidate(_ lines: [ExtractedLine], bodySize: CGFloat) -> Bool {
        guard lines.count >= 2, lines.count <= 25 else { return false }
        let sizes = lines.map(\.size)
        guard let minSize = sizes.min(), let maxSize = sizes.max(), maxSize - minSize <= 1.0 else { return false }
        let avg = sizes.reduce(0, +) / CGFloat(sizes.count)
        let smallerOffset = avg <= bodySize * 0.92 && avg >= bodySize * 0.6
        let boldOffset = lines.allSatisfy(\.bold) && avg > bodySize * 0.95 && avg < bodySize * 1.4
        return smallerOffset || boldOffset
    }

    /// Fallback code signal for when the font-name mono check misses: some
    /// PDFs (verified on *The Pragmatic Programmer*'s code listings) lose
    /// the embedded monospace font's real PostScript name to substitution —
    /// `attributedString` reports plain "Helvetica" for a listing set at
    /// 6.8pt against a 10pt body, with no "Mono"/"Courier" name to key off.
    /// A distinctly smaller run with code-shaped punctuation density catches
    /// these; it recovers correct block typing and line-boundary
    /// preservation, though indentation is already lost by extraction time
    /// (only the font-name path preserves it — see `normalize`).
    private static func looksLikeCode(_ text: String) -> Bool {
        guard !text.isEmpty else { return false }
        if text.hasSuffix("{") || text.hasSuffix("}") || text.hasSuffix(";") { return true }
        let hints: Set<Character> = ["{", "}", ";", "(", ")", "<", ">", "=", "+", "_"]
        let hintCount = text.filter { hints.contains($0) }.count
        return hintCount >= 2 && Double(hintCount) / Double(text.count) >= 0.06
    }

    private static func looksLikeCodeLine(_ l: ExtractedLine, bodySize: CGFloat) -> Bool {
        guard l.size <= bodySize * 0.78, l.size >= bodySize * 0.4 else { return false }
        return looksLikeCode(l.text)
    }

    private enum RunKind: Equatable {
        case code
        case list(numbered: Bool)
        case quote
        case paragraph
    }

    /// Converts one classified run of lines into its typed block. Code lines
    /// are kept one-per-item (no reflow, indentation preserved from
    /// extraction); list lines are split into items at each marker, with
    /// unmarked lines merged into the current item as wrapped continuations;
    /// quote/paragraph runs are reflowed like ticket 06's paragraphs, with a
    /// second pass promoting paragraph runs to `box` on a label or font-
    /// offset match.
    private static func block(for kind: RunKind, lines: [ExtractedLine], bodySize: CGFloat, medianLen: Int) -> ContentBlock {
        switch kind {
        case .code:
            return ContentBlock(
                kind: .code,
                items: lines.map { ContentBlockItem(marker: nil, text: $0.text) },
                label: nil
            )

        case .list(let numbered):
            var items: [ContentBlockItem] = []
            for l in lines {
                if let m = listMarker(l.text) {
                    let content = String(l.text.dropFirst(m.marker.count)).trimmingCharacters(in: .whitespaces)
                    items.append(ContentBlockItem(marker: m.marker, text: content))
                } else if !items.isEmpty {
                    let prev = items[items.count - 1].text
                    if prev.hasSuffix("-"), let first = l.text.first, first.isLowercase {
                        let head = keepsHyphen(prev, l.text) ? prev : String(prev.dropLast())
                        items[items.count - 1].text = head + l.text
                    } else {
                        items[items.count - 1].text = prev + " " + l.text
                    }
                } else {
                    items.append(ContentBlockItem(marker: nil, text: l.text))
                }
            }
            return ContentBlock(kind: numbered ? .numberedList : .bulletList, items: items, label: nil)

        case .quote:
            let items = reflow(lines, medianLen: medianLen).map { ContentBlockItem(marker: nil, text: $0) }
            return ContentBlock(kind: .quote, items: items, label: nil)

        case .paragraph:
            if let first = lines.first, let label = boxLabel(first), lines.count > 1 {
                let items = reflow(Array(lines.dropFirst()), medianLen: medianLen)
                    .map { ContentBlockItem(marker: nil, text: $0) }
                return ContentBlock(kind: .box, items: items, label: label)
            }
            if isBoxCandidate(lines, bodySize: bodySize) {
                let items = reflow(lines, medianLen: medianLen).map { ContentBlockItem(marker: nil, text: $0) }
                return ContentBlock(kind: .box, items: items, label: nil)
            }
            let items = reflow(lines, medianLen: medianLen).map { ContentBlockItem(marker: nil, text: $0) }
            return ContentBlock(kind: .paragraph, items: items, label: nil)
        }
    }

    /// Groups a section's body lines into typed blocks. Mono lines (or lines
    /// that merely *look* like code — see `looksLikeCodeLine`) always
    /// start/continue a code run; marker lines always start/continue a list
    /// run (a fresh marker is a new item, never a continuation of whatever
    /// came before); everything else continues the currently open run
    /// (paragraph/list-item/quote-item wrap) while it isn't yet "closed" —
    /// same closing heuristic ticket 06 used for paragraph breaks, since
    /// PDFKit gives no blank-line/geometry signal — otherwise opens a new
    /// quote (italic) or paragraph run.
    private static func blockify(_ lines: [ExtractedLine], bodySize: CGFloat, medianLen: Int) -> [ContentBlock] {
        guard !lines.isEmpty else { return [] }
        let shortLine = Int(Double(medianLen) * 0.8)

        func closesUnit(_ l: ExtractedLine) -> Bool {
            let endsSentence = l.text.last.map { ".!?:\u{201D}\")".contains($0) } ?? false
            return endsSentence && l.text.count < shortLine
        }

        struct Run {
            var kind: RunKind
            var lines: [ExtractedLine]
            var closed: Bool
        }
        var runs: [Run] = []

        func openRun(_ kind: RunKind, _ l: ExtractedLine) {
            runs.append(Run(kind: kind, lines: [l], closed: closesUnit(l)))
        }
        func continueRun(_ l: ExtractedLine) {
            runs[runs.count - 1].lines.append(l)
            runs[runs.count - 1].closed = closesUnit(l)
        }
        /// Ticket 38: a run also ends when the TYPE changes under it.
        ///
        /// This used to be `closed`-only, and that was a latent bug that could
        /// not fire: style opened a run but never broke one, and since PDFKit
        /// reported no italics at all, quote runs never opened in the first
        /// place. The moment the font scan made `italic` real, an epigraph whose
        /// attribution line does not end in a full stop ("King Lear 1.4") left
        /// its quote run OPEN, and the roman body paragraph that followed was
        /// appended straight into the quote — the whole joke rendered as
        /// italic verse behind a quote rule.
        ///
        /// A closing heuristic based on punctuation can't catch that on its own,
        /// because an attribution legitimately has no terminal punctuation. The
        /// style is the signal, so the style has to be allowed to end a run.
        func canContinue(_ run: Run, _ l: ExtractedLine) -> Bool {
            if run.closed { return false }
            if case .code = run.kind { return false }   // code only continues via the mono check below
            // Only the QUOTE side of this is safe, and that asymmetry is
            // measured rather than assumed. Breaking a *paragraph* on an italic
            // line was tried and reverted: `linesFrom` takes one dominant style
            // per line, so a line carrying an italicised phrase reads as italic
            // and the paragraph split into paragraph|quote|paragraph — it
            // produced quotes like "rely on the properties of things you can't
            // control.", a fragment torn out of the middle of a sentence.
            //
            // A quote breaking on roman text has no such failure mode: an
            // epigraph really does end where the body face resumes.
            if case .quote = run.kind { return l.italic }
            return true
        }

        for l in lines {
            if l.mono || looksLikeCodeLine(l, bodySize: bodySize) {
                if case .code? = runs.last?.kind { continueRun(l) } else { openRun(.code, l) }
                continue
            }
            if let marker = listMarker(l.text) {
                if case .list? = runs.last?.kind { continueRun(l) } else { openRun(.list(numbered: marker.numbered), l) }
                continue
            }
            if let last = runs.last, canContinue(last, l) {
                continueRun(l)
            } else if l.italic {
                openRun(.quote, l)
            } else {
                openRun(.paragraph, l)
            }
        }

        return promoteCitations(coalesce(
            runs.map { block(for: $0.kind, lines: $0.lines, bodySize: bodySize, medianLen: medianLen) }
        ))
    }

    /// Ticket 38: lifts an epigraph's source line onto the quote as its
    /// citation, so it renders as an attribution instead of as another line of
    /// verse.
    ///
    /// Runs at this level rather than in `block(for:)` because the quote and its
    /// source are two separate runs by construction — the quote closes on its
    /// full stop, and `coalesce` then folds them into one block. The citation is
    /// only ever the LAST item, and only when the item before it finished a
    /// sentence: that is what separates *King Lear 1.4* from the closing short
    /// line of a quote that simply runs on.
    ///
    /// This is the deterministic half of what ticket 32 pays an LLM call to do.
    /// That pass still runs and is still worth it — it can recognise a citation
    /// this shape test cannot — but the common case no longer needs it.
    private static func promoteCitations(_ blocks: [ContentBlock]) -> [ContentBlock] {
        blocks.map { block in
            guard block.kind == .quote, block.label == nil, block.items.count >= 2,
                  let last = block.items.last?.text,
                  let previous = block.items[block.items.count - 2].text.last
            else { return block }

            let endsSentence = last.last.map { ".!?\u{201D}\"".contains($0) } ?? false
            let previousEndedSentence = ".!?\u{201D}\"".contains(previous)
            guard !endsSentence, previousEndedSentence,
                  last.count <= citationLimit, !last.isEmpty else { return block }

            var promoted = block
            promoted.items.removeLast()
            promoted.label = last
            return promoted
        }
    }

    /// Longest an epigraph's source line may be. A citation is a name and a
    /// locator ("King Lear 1.4", "Ed Yourdon, IEEE Software"); past this it is
    /// prose that happens to lack a full stop.
    private static let citationLimit = 60

    /// Folds consecutive blocks that draw the SAME chrome into one block, so a
    /// continuous flow renders as a single card instead of a stack of them.
    ///
    /// `blockify` closes a run at every paragraph end (`closesUnit`) — it has to,
    /// since PDFKit gives no blank-line signal — and then opens a fresh run for
    /// the next paragraph. For plain prose that is exactly right. For the
    /// decorated kinds it is not: a six-paragraph story set apart from the body
    /// (verified on *The Pragmatic Programmer*'s "Stone Soup" — one italic
    /// passage in the source) came out as six separate one-paragraph box cards
    /// stacked down the page, each with its own border and entry beat.
    ///
    /// Only `box` and `quote` fold. Code and list runs already coalesce while
    /// runs are built, and the undecorated kinds draw no chrome, so one block
    /// per paragraph is the correct shape for them.
    ///
    /// A LABELLED block always starts a new group — a fresh "TIP 53" means the
    /// previous callout ended — but it absorbs the unlabelled blocks that follow
    /// it, which are that same callout's later paragraphs.
    private static func coalesce(_ blocks: [ContentBlock]) -> [ContentBlock] {
        var out: [ContentBlock] = []
        for block in blocks {
            let foldable = block.kind == .box || block.kind == .quote
            if foldable, block.label == nil,
               let last = out.last, last.kind == block.kind {
                out[out.count - 1].items += block.items
                continue
            }
            out.append(block)
        }
        return out
    }
}
