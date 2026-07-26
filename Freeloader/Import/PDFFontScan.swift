import Foundation
import CoreGraphics

// Ticket 38: the font styles PDFKit will not tell us.
//
// `PDFPage.attributedString` reports the fonts it could RESOLVE, and it can only
// name fonts that are installed — so a book that embeds a subset of
// `Bookman-LightItalic` comes back as `Helvetica`. Measured on the real library:
// the pages declare 17 faces including 5 italic and 3 monospace; PDFKit reports
// 2, and 0 of the italics and 0 of the monos. That single fact is why ticket 20's
// quote detector scored a literal zero and why ticket 32 had to spend an LLM call
// per chapter to recover something the file states outright.
//
// The information was never missing. It is in each page's `/Resources /Font`
// dictionary, and which run uses which face is in the content stream. Both are
// reachable through CoreGraphics on macOS AND iPadOS, with no dependency.
//
// SCOPE, deliberately narrow: this supplies **italic / monospace / bold only**.
// Sizes still come from PDFKit, because the size heuristics already work and
// re-deriving a rendered size from the text matrix is a second source of truth
// that could disagree with them. Text still comes from PDFKit verbatim, so
// reading order, hyphenation repair and furniture stripping cannot regress —
// this only ever *annotates* what PDFKit already returned.

/// What the PDF itself says a run is set in.
struct PDFFace: Hashable, Sendable {
    var italic = false
    var mono = false
    var bold = false
}

enum PDFFontScan {

    // MARK: - Public entry point

    /// One `PDFFace` per character of `kitText`, or nil if the page's own text
    /// could not be aligned with PDFKit's confidently enough to trust.
    ///
    /// Returning nil rather than a partial answer is the point: a misaligned
    /// join would mark the *wrong* runs italic, and a confidently wrong style is
    /// worse than the absent one we have today.
    static func faces(page: CGPDFPage, kitText: String) -> [PDFFace]? {
        let fonts = fontTable(page)
        guard !fonts.isEmpty else { return nil }
        let scanned = scan(page: page, fonts: fonts)
        guard !scanned.characters.isEmpty else { return nil }
        return align(scanned: scanned, to: kitText)
    }

    /// Fraction of `kitText`'s letters the scan could account for. Exposed for
    /// the import-time diagnostic — a book scoring low is the signal that this
    /// path has met a PDF shape the corpus never covered.
    static func coverage(page: CGPDFPage, kitText: String) -> Double {
        guard let faces = faces(page: page, kitText: kitText) else { return 0 }
        let letters = kitText.filter { !$0.isWhitespace }.count
        guard letters > 0 else { return 1 }
        return Double(min(faces.count, kitText.count)) / Double(kitText.count)
    }

    // MARK: - The page's font table

    private struct FontEntry {
        var face: PDFFace
        /// Bytes per character code. Type0 composite fonts are 2, simple are 1.
        var codeWidth: Int
        /// `/ToUnicode` CMap, when the font ships one.
        var toUnicode: [UInt32: String]
    }

    private static func fontTable(_ page: CGPDFPage) -> [String: FontEntry] {
        guard let dict = page.dictionary else { return [:] }
        var resources: CGPDFDictionaryRef?
        guard CGPDFDictionaryGetDictionary(dict, "Resources", &resources),
              let res = resources else { return [:] }
        var fonts: CGPDFDictionaryRef?
        guard CGPDFDictionaryGetDictionary(res, "Font", &fonts), let fd = fonts else { return [:] }

        var table: [String: FontEntry] = [:]
        withUnsafeMutablePointer(to: &table) { pointer in
            CGPDFDictionaryApplyFunction(fd, { key, value, info in
                guard let info else { return }
                let out = info.assumingMemoryBound(to: [String: FontEntry].self)
                var font: CGPDFDictionaryRef?
                guard CGPDFObjectGetValue(value, .dictionary, &font), let f = font else { return }
                out.pointee[String(cString: key)] = PDFFontScan.entry(for: f)
            }, pointer)
        }
        return table
    }

    private static func entry(for font: CGPDFDictionaryRef) -> FontEntry {
        var subtype = ""
        var name: UnsafePointer<Int8>?
        if CGPDFDictionaryGetName(font, "Subtype", &name), let n = name {
            subtype = String(cString: n)
        }
        // A Type0 font is composite: its codes are multi-byte, and in practice
        // (Identity-H) always two. Simple fonts are one byte per code.
        let composite = subtype == "Type0"

        // A composite font hides its descriptor one level down, inside
        // /DescendantFonts — the array's single element.
        var descriptorHost: CGPDFDictionaryRef? = font
        if composite {
            var descendants: CGPDFArrayRef?
            if CGPDFDictionaryGetArray(font, "DescendantFonts", &descendants),
               let array = descendants, CGPDFArrayGetCount(array) > 0 {
                var child: CGPDFDictionaryRef?
                if CGPDFArrayGetDictionary(array, 0, &child) { descriptorHost = child }
            }
        }

        return FontEntry(
            face: face(of: font, descriptorHost: descriptorHost),
            codeWidth: composite ? 2 : 1,
            toUnicode: toUnicodeMap(font)
        )
    }

    /// The style of one face.
    ///
    /// Three signals, because each one is measurably wrong somewhere:
    ///
    /// - `/ItalicAngle` and `/Flags` bit 7 are the *reliable* italic tests. The
    ///   NAME is not: a real book here sets 1,105 runs in
    ///   `URWBookmanL-LighItal`, which no `contains("italic")` test matches —
    ///   the same silent-zero failure PDFKit was misdiagnosed for.
    /// - `/Flags` bit 1 (FixedPitch) is *not* reliable for monospace:
    ///   `LucidaTypewriter` does not set it. So mono falls back to the name.
    /// - `StemV` looks like a bold signal and is a trap — thresholding it marked
    ///   82.6% of one book bold. Bold comes from the name and the weight flag.
    private static func face(
        of font: CGPDFDictionaryRef, descriptorHost: CGPDFDictionaryRef?
    ) -> PDFFace {
        var base = ""
        var name: UnsafePointer<Int8>?
        if CGPDFDictionaryGetName(font, "BaseFont", &name), let n = name {
            base = String(cString: n)
        }
        // Strip the six-letter subset tag: "POIPOC+Bookman-LightItalic".
        if let plus = base.firstIndex(of: "+"), base.distance(from: base.startIndex, to: plus) == 6 {
            base = String(base[base.index(after: plus)...])
        }
        let lower = base.lowercased()

        var flags: CGPDFInteger = 0
        var italicAngle: CGPDFReal = 0
        if let host = descriptorHost {
            var descriptor: CGPDFDictionaryRef?
            if CGPDFDictionaryGetDictionary(host, "FontDescriptor", &descriptor),
               let d = descriptor {
                CGPDFDictionaryGetInteger(d, "Flags", &flags)
                CGPDFDictionaryGetNumber(d, "ItalicAngle", &italicAngle)
            }
        }
        let italicFlag = (flags & (1 << 6)) != 0        // bit 7, 1-based
        let serifFixed = (flags & (1 << 0)) != 0        // bit 1, FixedPitch

        let italicName = lower.contains("italic") || lower.contains("oblique")
            || lower.contains("ital") || lower.hasSuffix("-it")
        let monoName = lower.contains("mono") || lower.contains("courier")
            || lower.contains("typewriter") || lower.contains("consol")
        let boldName = lower.contains("bold") || lower.contains("demi")
            || lower.contains("heavy") || lower.contains("black")
            || lower.contains("semibold")

        return PDFFace(
            italic: italicFlag || italicAngle != 0 || italicName,
            mono: monoName || serifFixed,
            bold: boldName
        )
    }

    // MARK: - /ToUnicode

    /// Parses a font's `/ToUnicode` CMap into code → string.
    ///
    /// Not optional plumbing: `CGPDFStringCopyTextString` does NOT apply
    /// `/ToUnicode`, so on an Identity-H book every code decodes to a shifted
    /// glyph index and the join scores zero. Only `bfchar` and `bfrange` are
    /// handled, which is what real books use.
    private static func toUnicodeMap(_ font: CGPDFDictionaryRef) -> [UInt32: String] {
        var streamRef: CGPDFStreamRef?
        guard CGPDFDictionaryGetStream(font, "ToUnicode", &streamRef),
              let stream = streamRef else { return [:] }
        var format = CGPDFDataFormat.raw
        guard let data = CGPDFStreamCopyData(stream, &format) as Data? else { return [:] }
        guard let text = String(data: data, encoding: .isoLatin1) else { return [:] }

        var map: [UInt32: String] = [:]
        parseBFChar(text, into: &map)
        parseBFRange(text, into: &map)
        return map
    }

    private static func parseBFChar(_ text: String, into map: inout [UInt32: String]) {
        for body in sections(of: text, begin: "beginbfchar", end: "endbfchar") {
            let tokens = hexTokens(in: body)
            var i = 0
            while i + 1 < tokens.count {
                if let code = UInt32(tokens[i], radix: 16) {
                    map[code] = utf16BEString(tokens[i + 1])
                }
                i += 2
            }
        }
    }

    private enum CMapToken {
        case hex(String)
        case openArray
        case closeArray
    }

    /// A `bfrange` entry is `<lo> <hi> <dst>` or `<lo> <hi> [<d1> <d2> …]`, and
    /// the entries run together with no separator. So it has to be consumed as a
    /// token STREAM: an earlier attempt here rescanned from each `<`, which
    /// re-entered every triple at its second element and wrote a range starting
    /// at the previous entry's `hi` — silently corrupting most of the map. That
    /// bug styled 2.8% of a book's pages instead of ~99%, which is exactly the
    /// kind of failure that looks like "this approach doesn't work".
    private static func parseBFRange(_ text: String, into map: inout [UInt32: String]) {
        for body in sections(of: text, begin: "beginbfrange", end: "endbfrange") {
            let items = tokens(in: body)
            var i = 0
            while i + 2 < items.count {
                guard case .hex(let loText) = items[i], case .hex(let hiText) = items[i + 1],
                      let low = UInt32(loText, radix: 16),
                      let high = UInt32(hiText, radix: 16), high >= low, high - low < 65_536
                else { i += 1; continue }

                switch items[i + 2] {
                case .openArray:
                    var j = i + 3
                    var offset: UInt32 = 0
                    while j < items.count, case .hex(let value) = items[j] {
                        if low + offset <= high { map[low + offset] = utf16BEString(value) }
                        offset += 1
                        j += 1
                    }
                    i = j + 1                                  // step past `]`
                case .hex(let destination):
                    // The destination is a UTF-16BE string; a RANGE increments
                    // its last code unit, which is why this can't just add to a
                    // scalar when the destination is multi-unit.
                    if let start = UInt32(destination.suffix(4), radix: 16) {
                        let prefix = String(destination.dropLast(4))
                        for code in low...high {
                            let unit = start + (code - low)
                            map[code] = utf16BEString(
                                prefix + String(format: "%04X", unit)
                            )
                        }
                    }
                    i += 3
                case .closeArray:
                    i += 1
                }
            }
        }
    }

    private static func tokens(in text: String) -> [CMapToken] {
        var result: [CMapToken] = []
        var current = ""
        var inside = false
        for character in text {
            switch character {
            case "<": inside = true; current = ""
            case ">":
                if inside, !current.isEmpty { result.append(.hex(current)) }
                inside = false
            case "[" where !inside: result.append(.openArray)
            case "]" where !inside: result.append(.closeArray)
            default: if inside, character.isHexDigit { current.append(character) }
            }
        }
        return result
    }

    private static func sections(of text: String, begin: String, end: String) -> [String] {
        var result: [String] = []
        var rest = text[...]
        while let open = rest.range(of: begin), let close = rest.range(of: end),
              open.upperBound < close.lowerBound {
            result.append(String(rest[open.upperBound..<close.lowerBound]))
            rest = rest[close.upperBound...]
        }
        return result
    }

    /// The `<...>` hex literals in a CMap fragment, in order.
    private static func hexTokens(in text: String) -> [String] {
        var result: [String] = []
        var current = ""
        var inside = false
        for character in text {
            if character == "<" { inside = true; current = "" }
            else if character == ">" {
                if inside, !current.isEmpty { result.append(current) }
                inside = false
            } else if inside, character.isHexDigit {
                current.append(character)
            }
        }
        return result
    }

    /// A CMap destination is UTF-16BE, and may be several code units (a
    /// ligature mapping back to "fi", or a surrogate pair).
    private static func utf16BEString(_ hex: String) -> String {
        var units: [UInt16] = []
        var index = hex.startIndex
        while let next = hex.index(index, offsetBy: 4, limitedBy: hex.endIndex) {
            if let unit = UInt16(hex[index..<next], radix: 16) { units.append(unit) }
            index = next
        }
        return units.isEmpty ? "" : String(decoding: units, as: UTF16.self)
    }

    // MARK: - Scanning the content stream

    private final class ScanState {
        var fonts: [String: FontEntry] = [:]
        var current: FontEntry?
        var characters: [Character] = []
        var faces: [PDFFace] = []

        func append(_ text: String, face: PDFFace) {
            for character in text {
                characters.append(character)
                faces.append(face)
            }
        }
    }

    private struct Scanned {
        var characters: [Character]
        var faces: [PDFFace]
    }

    private static func scan(page: CGPDFPage, fonts: [String: FontEntry]) -> Scanned {
        let state = ScanState()
        state.fonts = fonts

        let table = CGPDFOperatorTableCreate()!
        CGPDFOperatorTableSetCallback(table, "Tf", { scanner, info in
            guard let info else { return }
            let state = Unmanaged<ScanState>.fromOpaque(info).takeUnretainedValue()
            var size: CGPDFReal = 0
            CGPDFScannerPopNumber(scanner, &size)
            var name: UnsafePointer<Int8>?
            if CGPDFScannerPopName(scanner, &name), let n = name {
                state.current = state.fonts[String(cString: n)]
            }
        })
        CGPDFOperatorTableSetCallback(table, "Tj", { scanner, info in
            guard let info else { return }
            let state = Unmanaged<ScanState>.fromOpaque(info).takeUnretainedValue()
            var string: CGPDFStringRef?
            if CGPDFScannerPopString(scanner, &string), let s = string { PDFFontScan.show(s, state) }
        })
        for op in ["'", "\""] {
            CGPDFOperatorTableSetCallback(table, op, { scanner, info in
                guard let info else { return }
                let state = Unmanaged<ScanState>.fromOpaque(info).takeUnretainedValue()
                var string: CGPDFStringRef?
                if CGPDFScannerPopString(scanner, &string), let s = string { PDFFontScan.show(s, state) }
            })
        }
        CGPDFOperatorTableSetCallback(table, "TJ", { scanner, info in
            guard let info else { return }
            let state = Unmanaged<ScanState>.fromOpaque(info).takeUnretainedValue()
            var array: CGPDFArrayRef?
            guard CGPDFScannerPopArray(scanner, &array), let items = array else { return }
            for i in 0..<CGPDFArrayGetCount(items) {
                var string: CGPDFStringRef?
                if CGPDFArrayGetString(items, i, &string), let s = string { PDFFontScan.show(s, state) }
            }
        })

        let info = Unmanaged.passUnretained(state).toOpaque()
        let stream = CGPDFContentStreamCreateWithPage(page)
        let scanner = CGPDFScannerCreate(stream, table, info)
        CGPDFScannerScan(scanner)
        CGPDFScannerRelease(scanner)
        CGPDFContentStreamRelease(stream)
        CGPDFOperatorTableRelease(table)

        return Scanned(characters: state.characters, faces: state.faces)
    }

    private static func show(_ string: CGPDFStringRef, _ state: ScanState) {
        guard let entry = state.current else { return }
        let length = CGPDFStringGetLength(string)
        guard length > 0, let bytes = CGPDFStringGetBytePtr(string) else { return }

        var text = ""
        if entry.codeWidth == 2 {
            var i = 0
            while i + 1 < length {
                let code = UInt32(bytes[i]) << 8 | UInt32(bytes[i + 1])
                text += entry.toUnicode[code] ?? ""
                i += 2
            }
        } else {
            for i in 0..<length {
                let code = UInt32(bytes[i])
                if let mapped = entry.toUnicode[code] {
                    text += mapped
                } else if let scalar = Unicode.Scalar(code), code >= 32 {
                    // No CMap: a simple font's codes are its encoding, which for
                    // the Latin text this app reads is Latin-1 to a very good
                    // approximation. The alignment step is what catches it when
                    // that is not true — a page that doesn't line up is dropped.
                    text.append(Character(scalar))
                }
            }
        }
        state.append(text, face: entry.face)
    }

    // MARK: - The join

    /// Maps the scan's faces onto PDFKit's string.
    ///
    /// The two texts do not agree character-for-character — PDFKit inserts line
    /// breaks the content stream has no notion of, collapses spacing, and
    /// expands some ligatures — so alignment ignores whitespace and compares
    /// only letters, walking both sides together and resyncing on mismatch.
    ///
    /// If too little of the page lines up, the whole page is refused. A page
    /// half-aligned is a page where some runs carry another run's style.
    private static func align(scanned: Scanned, to kitText: String) -> [PDFFace]? {
        let kit = Array(kitText)
        var result = [PDFFace](repeating: PDFFace(), count: kit.count)

        // Where each letter occurs in the scan, so a lost cursor can find its
        // way back instead of giving up. A fixed forward window cannot: the
        // content stream is free to draw a running header LAST where PDFKit
        // returns it FIRST, and one such dislocation desynced the rest of the
        // page — which refused half of a real book's pages.
        var positions: [Character: [Int]] = [:]
        for (index, character) in scanned.characters.enumerated() where !character.isWhitespace {
            positions[Character(character.lowercased()), default: []].append(index)
        }

        var scanIndex = 0
        var matched = 0
        var comparable = 0

        for (kitIndex, character) in kit.enumerated() {
            guard !character.isWhitespace else {
                // Whitespace inherits the previous run so a styled span isn't
                // broken by the spaces inside it.
                if kitIndex > 0 { result[kitIndex] = result[kitIndex - 1] }
                continue
            }
            comparable += 1

            let candidates = positions[Character(character.lowercased())] ?? []
            // The next occurrence at or after the cursor; failing that, the
            // first anywhere — the cursor has jumped backwards in the stream.
            let forward = candidates.firstIndex { $0 >= scanIndex }
            let found = forward.map { candidates[$0] } ?? candidates.first

            if let found, agrees(scanned, at: found, with: kit, at: kitIndex) {
                result[kitIndex] = scanned.faces[found]
                scanIndex = found + 1
                matched += 1
            } else if kitIndex > 0 {
                result[kitIndex] = result[kitIndex - 1]
            }
        }

        guard comparable > 0 else { return nil }
        let rate = Double(matched) / Double(comparable)
        guard rate >= minimumMatchRate else { return nil }

        // Re-index from Characters to UTF-16 offsets, because that is the space
        // `NSAttributedString`'s ranges live in and the caller walks them. A
        // grapheme wider than one code unit repeats its face across its units.
        var expanded: [PDFFace] = []
        expanded.reserveCapacity(kitText.utf16.count)
        for (index, character) in kit.enumerated() {
            for _ in 0..<character.utf16.count { expanded.append(result[index]) }
        }
        return expanded
    }

    /// How much of a page must line up before its styles are trusted.
    private static let minimumMatchRate = 0.80

    /// Confirms a candidate landing by checking the next few letters agree.
    ///
    /// A single-character match is worth little — every `e` in the page is a
    /// candidate for every `e` — so a landing only counts if the short run
    /// after it lines up too. This is what keeps the next-occurrence search
    /// from stitching a style onto the wrong word.
    private static func agrees(
        _ scanned: Scanned, at scanIndex: Int, with kit: [Character], at kitIndex: Int
    ) -> Bool {
        var checked = 0
        var s = scanIndex, k = kitIndex
        while checked < 4, s < scanned.characters.count, k < kit.count {
            let a = scanned.characters[s], b = kit[k]
            if a.isWhitespace { s += 1; continue }
            if b.isWhitespace { k += 1; continue }
            guard a.lowercased() == b.lowercased() else { return false }
            s += 1; k += 1; checked += 1
        }
        return true
    }
}
