import Foundation

// Drives the app's REAL emphasis decision (`Bionic.wordEmphases`) over a real
// extracted book, and reports what it chose to shout about.
//
// Ticket 26's method note is the reason this exists rather than a mirror of the
// rule: the first run of that ticket's own measurement drove a copy of the rule
// and reported `a` as the book's most-highlighted word. Only the real function
// tells the truth about the real page.

let path = CommandLine.arguments[1]
let mode = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "census"
let filter = CommandLine.arguments.count > 3 ? CommandLine.arguments[3] : ""

let doc = try PDFExtraction.extract(url: URL(fileURLWithPath: path))
let book = PDFExtraction.structure(
    doc, fallbackTitle: URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent
)

// Exactly `StructuredBook.bodyParagraphs()` (BookPreparer.swift:550) — code
// blocks excluded, everything else in.
let paragraphs: [String] = book.chapters.flatMap { chapter in
    chapter.sections.flatMap { section -> [String] in
        section.blocks.filter { $0.kind != .code }.flatMap { $0.items.map(\.text) }
    }
}
let terms = BookTermWeights.build(from: paragraphs)

/// One token as the emphasis pass saw it.
struct Token {
    let raw: String
    let normalized: String
    let emphasis: Bionic.WordEmphasis
    let significant: Int
    let boldSignificant: Int
    /// Every significant character is bold — ticket 26's "highlighted whole".
    ///
    /// A ONE-letter token is excluded, and that exclusion is the whole reason
    /// this is a computed property with a comment. Ticket 04's flat prefix
    /// bolds the single letter of `a` too, so counting it as a highlight is a
    /// detector bug — it is the exact bug ticket 26's own first measurement
    /// hit, which reported `a` as the book's most-emphasised word.
    var isFull: Bool { significant > 1 && boldSignificant == significant }
}

func significantCount(_ s: Substring) -> Int {
    s.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }.count
}

/// Walks the emphasis the same way the renderer does: `boldCount` is a
/// CHARACTER offset, so the significant characters inside it have to be counted
/// rather than assumed.
func tokens(of paragraph: String) -> [Token] {
    let words = paragraph.split(separator: " ", omittingEmptySubsequences: false)
    let emphases = Bionic.wordEmphases(for: words, mode: .meaning, terms: terms)
    return words.indices.map { i in
        let word = words[i]
        let e = emphases[i]
        let head = word.prefix(e.boldCount)
        return Token(
            raw: String(word),
            normalized: WordFeatureStore.normalize(String(word)),
            emphasis: e,
            significant: significantCount(word),
            boldSignificant: significantCount(head)
        )
    }
}

/// What kind of thing a token is, for a census of what wins the ink.
/// Deliberately describes the SHAPE of the token, not what the app calls it —
/// the point is to find out which shapes are stealing sentences.
func shape(_ t: Token) -> String {
    let n = t.normalized
    if n.isEmpty { return "empty" }
    let lower = t.raw.lowercased()
    if lower.contains("http") || lower.contains("www.") { return "url" }
    if n.allSatisfy(\.isNumber) { return "numeral" }
    let hasDigit = n.contains { $0.isNumber }
    let hasLetter = n.contains { $0.isLetter }
    if hasDigit && hasLetter { return "alphanumeric" }
    if hasDigit { return "numeric-mixed" }
    if !hasLetter { return "symbol" }
    if t.raw.first == "[" || t.raw.last == "]" { return "bracketed" }
    return "word"
}

var all: [Token] = []
for paragraph in paragraphs { all.append(contentsOf: tokens(of: paragraph)) }
let bodied = all.filter { $0.significant > 0 }

switch mode {
case "census":
    print("BOOK: \(book.title)")
    print("paragraphs: \(paragraphs.count)  tokens: \(bodied.count)")
    let full = bodied.filter(\.isFull)
    let ink = bodied.reduce(0.0) { $0 + Double($1.boldSignificant) / Double($1.significant) }
    print(String(
        format: "highlighted whole: %d (%.1f%%)   mean bold ink: %.1f%%",
        full.count, Double(full.count) / Double(bodied.count) * 100,
        ink / Double(bodied.count) * 100
    ))

    print("\n-- shape of every token vs shape of the HIGHLIGHTED ones --")
    var allShapes: [String: Int] = [:]
    var fullShapes: [String: Int] = [:]
    for t in bodied { allShapes[shape(t), default: 0] += 1 }
    for t in full { fullShapes[shape(t), default: 0] += 1 }
    // Every shape the BOOK contains, so a shape with zero highlights is
    // reported as zero rather than being invisible.
    for (k, corpus) in allShapes.sorted(by: { $0.value > $1.value }) {
        let v = fullShapes[k] ?? 0
        print(String(
            format: "  %-14@ %6d highlighted  of %6d in the book (%.1f%% of that shape, %.1f%% of all ink)",
            k as NSString, v, corpus,
            Double(v) / Double(max(corpus, 1)) * 100,
            Double(v) / Double(max(full.count, 1)) * 100
        ))
    }

    print("\n-- the highlighted numerals, as they appear on the page --")
    var raws: [String: Int] = [:]
    for t in full where shape(t) == "numeral" { raws[t.raw, default: 0] += 1 }
    let line = raws.sorted { ($0.value, $1.key) > ($1.value, $0.key) }
        .prefix(24).map { "\($0.key)×\($0.value)" }.joined(separator: "  ")
    print("  " + line)

    print("\n-- most highlighted forms --")
    var counts: [String: Int] = [:]
    for t in full { counts[t.normalized, default: 0] += 1 }
    for (word, n) in counts.sorted(by: { ($0.value, $1.key) > ($1.value, $0.key) }).prefix(30) {
        print(String(format: "  %5d  %@   [%@]", n, word, shape(full.first { $0.normalized == word }!)))
    }

case "shape":
    // Every highlighted token of one shape, with its sentence, so a claim about
    // a shape can be read rather than trusted.
    for paragraph in paragraphs {
        let ts = tokens(of: paragraph)
        guard ts.contains(where: { $0.isFull && shape($0) == filter }) else { continue }
        print(ts.map { $0.isFull ? "«\($0.raw)»" : $0.raw }.joined(separator: " "))
        print("")
    }

case "grep":
    // Paragraphs containing a literal, with highlights marked. For checking a
    // specific token's before/after.
    for paragraph in paragraphs where paragraph.localizedCaseInsensitiveContains(filter) {
        let ts = tokens(of: paragraph)
        print(ts.map { $0.isFull ? "«\($0.raw)»" : $0.raw }.joined(separator: " "))
        print("")
    }

case "text":
    // One sentence, every token's real decision. For checking a claim about a
    // token shape without hunting for a book that contains one.
    let ts = tokens(of: filter)
    print("token            norm           res            fnWord  salience  bold  sig  FULL")
    for t in ts {
        let f = WordFeatureStore.shared.features(for: t.raw)
        print(String(
            format: "%-16@ %-14@ %-14@ %-7@ %8.3f  %4d %4d  %@",
            t.raw as NSString, t.normalized as NSString,
            String(describing: f.resolution) as NSString,
            (f.isFunctionWord ? "yes" : "no") as NSString,
            t.emphasis.salience, t.emphasis.boldCount, t.significant,
            (t.isFull ? "<<<" : "") as NSString
        ))
    }

default:
    print("usage: emphasis <pdf> [census|shape <shape>|grep <text>|text <sentence>]")
}
