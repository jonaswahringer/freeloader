import Foundation
import SwiftData

/// A source-level result for one static HTML site. It intentionally stops just
/// before SwiftData: a collection import creates several shelf books, whereas
/// the current persistence seam returns exactly one `Book`.
struct HTMLImportPlan {
    var collectionTitle: String?
    var volumes: [HTMLImportedVolume]
    var diagnostics: [String]
}

/// One ordinary reading book in a site-level import. A future collection-aware
/// persistence layer owns the relationship between this value and its parent
/// `LibraryCollection`; the reader itself only needs the structured book.
struct HTMLImportedVolume {
    var title: String
    var sourceURL: URL
    var book: StructuredBook
}

enum HTMLImportError: LocalizedError {
    case unsupportedURL
    case cannotRead(String)
    case malformedHTML(String)
    case unsupportedHTML(String)
    case noReadableBooks
    case alreadyImported(String)

    var errorDescription: String? {
        switch self {
        case .unsupportedURL:
            "Choose an http(s) link to a static HTML book, or a local HTML fixture."
        case .cannotRead(let name):
            "Freeloader couldn’t read “\(name)”. Check the link, then try again."
        case .malformedHTML(let name):
            "“\(name)” is malformed HTML and couldn’t be imported safely."
        case .unsupportedHTML(let name):
            "“\(name)” doesn’t contain the static book structure Freeloader can read."
        case .noReadableBooks:
            "This page did not link to any readable same-site book chapters."
        case .alreadyImported(let title):
            "“\(title)” is already in this collection."
        }
    }
}

/// A deliberately bounded, dependency-free importer for static book sites.
///
/// It is not a browser and does not pretend to import arbitrary web apps. The
/// supported contract is the AOSA shape: an index with volume `<h2>` headings
/// and HTML article links, plus article pages whose semantic tags declare the
/// reading blocks. JavaScript-rendered pages and cross-host links are rejected
/// rather than silently scraped into an incomplete book.
enum HTMLImporter {
    private struct IndexEntry {
        var title: String
        var url: URL
    }

    private struct IndexVolume {
        var title: String
        var entries: [IndexEntry]
    }

    private struct ParsedIndex {
        var title: String?
        var volumes: [IndexVolume]
    }

    private struct ParsedArticle {
        var title: String
        var author: String?
        var chapter: StructuredChapter
        var diagnostics: [String]
        /// Every `id` this article declared on a heading, mapped to the
        /// section that heading opens (ticket 48). Chapter-relative, because
        /// only `plan` knows which chapter index this article lands at —
        /// articles that fail to fetch are skipped.
        var anchors: [String: Int] = [:]
    }

    private enum Token {
        case start(String, [String: String])
        case end(String)
        case text(String)
    }

    private struct Capture {
        var tag: String
        var attributes: [String: String]
        var text = ""
        /// Links closed inside this capture so far (ticket 48), as ranges into
        /// the NORMALIZED text this capture will eventually produce.
        var links: [LinkSpan] = []
    }

    /// Fetch and parse an index or direct article. Index imports return one
    /// `StructuredBook` per volume; a direct article returns one single-chapter
    /// book. Fetching is deliberately same-host and static-only.
    static func plan(at sourceURL: URL) async throws -> HTMLImportPlan {
        try validateSourceURL(sourceURL)
        let source = try await fetch(sourceURL)
        let tokens = try tokenize(source, named: sourceURL.lastPathComponent)
        let index = parseIndex(tokens, baseURL: sourceURL)

        guard !index.volumes.isEmpty else {
            let article = try parseArticle(
                tokens, fallbackTitle: fallbackTitle(sourceURL), baseURL: sourceURL
            )
            var book = StructuredBook(
                title: article.title,
                author: article.author,
                chapters: [article.chapter],
                diagnostics: ["HTML article: \(sourceURL.absoluteString)"] + article.diagnostics
            )
            book = BookLinks.resolvingLinks(
                in: book, anchors: anchorTable(article.anchors, at: 0, url: sourceURL)
            )
            return HTMLImportPlan(
                collectionTitle: nil,
                volumes: [HTMLImportedVolume(title: book.title, sourceURL: sourceURL, book: book)],
                diagnostics: ["Direct HTML article"]
            )
        }

        var imported: [HTMLImportedVolume] = []
        var diagnostics: [String] = []
        for volume in index.volumes {
            var chapters: [StructuredChapter] = []
            var volumeDiagnostics: [String] = []
            var anchors: BookLinks.AnchorTable = [:]
            for entry in volume.entries where isSameHost(entry.url, as: sourceURL) {
                do {
                    let articleHTML = try await fetch(entry.url)
                    let article = try parseArticle(
                        try tokenize(articleHTML, named: entry.url.lastPathComponent),
                        fallbackTitle: entry.title,
                        chapterTitle: entry.title,
                        baseURL: entry.url
                    )
                    // Built as chapters LAND, never from `volume.entries`: the
                    // catch below skips an article that failed to fetch, and
                    // every later index would otherwise be off by one.
                    let index = chapters.count
                    chapters.append(article.chapter)
                    anchors.merge(
                        anchorTable(article.anchors, at: index, url: entry.url)
                    ) { first, _ in first }
                    volumeDiagnostics.append(contentsOf: article.diagnostics)
                } catch is CancellationError {
                    throw CancellationError()
                } catch {
                    // A 26-chapter volume remains useful without one page. The
                    // omission is carried into diagnostics, never hidden.
                    volumeDiagnostics.append("Skipped \(entry.title): \(error.localizedDescription)")
                }
            }
            guard !chapters.isEmpty else {
                diagnostics.append("Skipped \(volume.title): no readable same-host chapters")
                continue
            }
            var book = StructuredBook(
                title: volume.title,
                author: nil,
                chapters: chapters,
                diagnostics: [
                    "HTML volume: \(volume.title)",
                    "Static chapters: \(chapters.count)"
                ] + volumeDiagnostics
            )
            // Each volume is its own book, so a link into a DIFFERENT volume
            // must stay external. That falls out for free: its URL is simply
            // not in this volume's table.
            book = BookLinks.resolvingLinks(in: book, anchors: anchors)
            imported.append(HTMLImportedVolume(title: volume.title, sourceURL: sourceURL, book: book))
        }
        guard !imported.isEmpty else { throw HTMLImportError.noReadableBooks }
        let isAOSA = sourceURL.host?.lowercased() == "aosabook.org"
            || index.title == "The Architecture of Open Source Applications"
        let collectionTitle = isAOSA ? "AOSA" : index.title
        return HTMLImportPlan(
            collectionTitle: collectionTitle,
            volumes: imported,
            diagnostics: diagnostics + [
                "Static HTML index: \(sourceURL.absoluteString)",
                "Site title: \(index.title ?? "unknown")"
            ]
        )
    }

    /// The SwiftData half is intentionally thin: HTML has already declared the
    /// hierarchy, so persistence only gives each parsed volume a shelf book and
    /// places those books under the plan's collection.
    @MainActor
    static func importHTML(
        at sourceURL: URL,
        parentCollection: LibraryCollection? = nil,
        isPreview: Bool = false,
        into context: ModelContext,
        report: @escaping @Sendable (PreparationStage) -> Void = { _ in }
    ) async throws -> [Book] {
        report(.reading)
        let importPlan = try await plan(at: sourceURL)
        // A preview has one reader and one keep/discard decision. A site index
        // creates several books, so it remains a library import instead of
        // leaving invisible sibling previews behind when the first one closes.
        guard !isPreview || (importPlan.collectionTitle == nil && importPlan.volumes.count == 1) else {
            throw HTMLImportError.unsupportedHTML("Open a single article, not a book index")
        }
        try Task.checkCancellation()
        report(.structuring)
        try Task.checkCancellation()
        report(.cover) // Captions are retained; images deliberately are not.
        try Task.checkCancellation()
        report(.saving)
        return try StructuredBookPersistence.persist(
            importPlan,
            parentCollection: parentCollection,
            isPreview: isPreview,
            into: context
        )
    }

    // MARK: Fetching

    private static func validateSourceURL(_ url: URL) throws {
        guard let scheme = url.scheme?.lowercased(), ["https", "http", "file"].contains(scheme) else {
            throw HTMLImportError.unsupportedURL
        }
        if scheme != "file", url.host == nil { throw HTMLImportError.unsupportedURL }
    }

    private static func fetch(_ url: URL) async throws -> String {
        try Task.checkCancellation()
        if url.isFileURL {
            do {
                let data = try Data(contentsOf: url)
                guard let text = String(data: data, encoding: .utf8) else {
                    throw HTMLImportError.cannotRead(url.lastPathComponent)
                }
                return text
            } catch let error as HTMLImportError {
                throw error
            } catch {
                throw HTMLImportError.cannotRead(url.lastPathComponent)
            }
        }
        let (data, response) = try await URLSession.shared.data(from: url)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw HTMLImportError.cannotRead(url.absoluteString)
        }
        guard let text = String(data: data, encoding: .utf8) else {
            throw HTMLImportError.cannotRead(url.lastPathComponent)
        }
        try Task.checkCancellation()
        return text
    }

    private static func isSameHost(_ candidate: URL, as root: URL) -> Bool {
        if root.isFileURL { return candidate.isFileURL }
        return candidate.scheme?.lowercased() == root.scheme?.lowercased()
            && candidate.host?.lowercased() == root.host?.lowercased()
    }

    private static func fallbackTitle(_ url: URL) -> String {
        let name = url.deletingPathExtension().lastPathComponent
        return name.isEmpty ? "HTML Book" : name
    }

    // MARK: Index and article assembly

    private static func parseIndex(_ tokens: [Token], baseURL: URL) -> ParsedIndex {
        var captures: [Capture] = []
        var title: String?
        var currentVolume: Int?
        var volumes: [IndexVolume] = []
        var tableDepth = 0
        var tableCell = -1

        func appendText(_ text: String, to captures: inout [Capture]) {
            for index in captures.indices { captures[index].text += text }
        }

        for token in tokens {
            switch token {
            case .text(let text): appendText(text, to: &captures)
            case .start(let tag, let attributes):
                if tag == "br" { appendText("\n", to: &captures) }
                if tag == "table" { tableDepth += 1 }
                if tag == "tr", tableDepth > 0 { tableCell = -1 }
                if (tag == "td" || tag == "th"), tableDepth > 0 { tableCell += 1 }
                if ["title", "h2", "a"].contains(tag) { captures.append(Capture(tag: tag, attributes: attributes)) }
            case .end(let tag):
                if tag == "table" { tableDepth = max(0, tableDepth - 1) }
                guard let index = captures.lastIndex(where: { $0.tag == tag }) else { continue }
                let capture = captures.remove(at: index)
                let text = normalized(capture.text)
                switch tag {
                case "title":
                    if !text.isEmpty { title = text }
                case "h2":
                    guard isBookVolume(text) else { currentVolume = nil; continue }
                    volumes.append(IndexVolume(title: text, entries: []))
                    currentVolume = volumes.indices.last
                case "a":
                    guard let currentVolume,
                          tableDepth > 0, tableCell == 1,
                          let href = capture.attributes["href"],
                          let resolved = URL(string: href, relativeTo: baseURL)?.absoluteURL,
                          let link = withoutFragment(resolved),
                          isHTMLArticle(link), !text.isEmpty else { continue }
                    guard !volumes[currentVolume].entries.contains(where: { $0.url == link }) else { continue }
                    volumes[currentVolume].entries.append(IndexEntry(title: text, url: link))
                default: break
                }
            }
        }
        return ParsedIndex(title: title, volumes: volumes.filter { !$0.entries.isEmpty })
    }

    private static func isBookVolume(_ title: String) -> Bool {
        let lowered = title.lowercased()
        guard !lowered.contains("license"), !lowered.contains("contributing") else { return false }
        return lowered.contains("volume") || lowered.contains("open source applications") || lowered.contains("500 lines")
    }

    private static func isHTMLArticle(_ url: URL) -> Bool {
        let path = url.path.lowercased()
        return path.hasSuffix(".html") || path.hasSuffix(".htm")
    }

    /// Turns one article's relative heading anchors into absolute keys, plus
    /// the article's own URL so a plain cross-file `href="ch3.html"` lands at
    /// the top of that chapter.
    private static func anchorTable(
        _ anchors: [String: Int], at chapterIndex: Int, url: URL
    ) -> BookLinks.AnchorTable {
        var table: BookLinks.AnchorTable = [:]
        let base = (withoutFragment(url) ?? url).absoluteString
        table[base] = BookAnchor(chapterIndex: chapterIndex, sectionIndex: 0)
        for (fragment, section) in anchors {
            table[base + fragment] = BookAnchor(
                chapterIndex: chapterIndex, sectionIndex: section
            )
        }
        return table
    }

    private static func withoutFragment(_ url: URL) -> URL? {
        var components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        components?.fragment = nil
        return components?.url
    }

    private static func parseArticle(
        _ tokens: [Token], fallbackTitle: String, chapterTitle: String? = nil,
        baseURL: URL? = nil
    ) throws -> ParsedArticle {
        var captures: [Capture] = []
        var ignoredTags: [String] = []
        var listKind: ContentBlockKind?
        var listItems: [ContentBlockItem] = []
        var blockquoteDepth = 0
        var tableDepth = 0
        var tableRows: [[String]] = []
        var tableCells: [String] = []
        var sections: [StructuredSection] = []
        var section = StructuredSection(title: nil, blocks: [])
        var h1 = ""
        var author: String?
        var diagnostics: [String] = []
        // Anchors are staged like Markdown's, because `closeSection` drops a
        // section with no blocks and its index would then belong to whatever
        // lands there next.
        var anchors: [String: Int] = [:]
        var pendingSection: [String] = []

        func appendText(_ text: String) {
            guard ignoredTags.isEmpty else { return }
            for index in captures.indices { captures[index].text += text }
        }
        func closeSection() {
            if !section.blocks.isEmpty || section.title != nil {
                for fragment in pendingSection { anchors[fragment] = sections.count }
                sections.append(section)
            }
            pendingSection = []
            section = StructuredSection(title: nil, blocks: [])
        }
        func appendBlock(_ block: ContentBlock) {
            guard !block.items.isEmpty else { return }
            section.blocks.append(block)
        }

        for token in tokens {
            switch token {
            case .text(let text): appendText(text)
            case .start(let tag, let attributes):
                if !ignoredTags.isEmpty {
                    if !voidTag(tag) { ignoredTags.append(tag) }
                    continue
                }
                if ignores(tag: tag, attributes: attributes) {
                    ignoredTags.append(tag)
                    continue
                }
                if tag == "br" { appendText("\n") }
                // `a` joins the captured tags (ticket 48). `appendText` fans
                // into every open capture, so an anchor inside a paragraph
                // accumulates its own label while the paragraph still sees the
                // text exactly once.
                if ["h1", "h2", "h3", "p", "pre", "blockquote", "figcaption", "li", "td", "th", "a"].contains(tag) {
                    captures.append(Capture(tag: tag, attributes: attributes))
                }
                if tag == "ul" { listKind = .bulletList; listItems = [] }
                if tag == "ol" { listKind = .numberedList; listItems = [] }
                if tag == "blockquote" { blockquoteDepth += 1 }
                if tag == "table" { tableDepth += 1 }
                if tag == "tr" { tableCells = [] }
            case .end(let tag):
                if !ignoredTags.isEmpty {
                    if ignoredTags.last == tag { ignoredTags.removeLast() }
                    continue
                }
                switch tag {
                case "ul", "ol":
                    if let listKind, !listItems.isEmpty {
                        appendBlock(ContentBlock(kind: listKind, items: listItems, label: nil))
                    }
                    listKind = nil
                    listItems = []
                case "tr":
                    if !tableCells.isEmpty { tableRows.append(tableCells) }
                    tableCells = []
                case "table":
                    if !tableRows.isEmpty {
                        appendBlock(ContentBlock(
                            kind: .table,
                            items: tableRows.map { row in
                                ContentBlockItem(
                                    marker: nil,
                                    text: row.joined(separator: " / "),
                                    columns: row
                                )
                            },
                            label: nil
                        ))
                    }
                    tableRows = []
                    tableDepth = max(0, tableDepth - 1)
                default: break
                }

                guard let index = captures.lastIndex(where: { $0.tag == tag }) else { continue }
                let capture = captures.remove(at: index)
                let text = tag == "pre" ? verbatim(capture.text) : normalized(capture.text)
                guard !text.isEmpty else { continue }
                switch tag {
                // `<br>` in AOSA's H1 separates the volume name from the
                // article name. Keep that structural newline until
                // `articleTitle` chooses the latter for a direct import.
                case "h1":
                    h1 = capture.text
                    // The article's own H1 names the chapter, so it addresses
                    // the top of it rather than any section within.
                    if let id = capture.attributes["id"] { anchors["#" + id] = 0 }
                case "h2":
                    closeSection()
                    section.title = text
                    if let id = capture.attributes["id"] { pendingSection.append("#" + id) }
                case "h3":
                    // An H3 becomes a paragraph rather than a section, so its
                    // id addresses the section it sits in.
                    if let id = capture.attributes["id"] { pendingSection.append("#" + id) }
                    appendBlock(paragraph(text))
                case "p":
                    if capture.attributes["class"]?.lowercased().contains("author") == true {
                        author = text
                    } else if listKind == nil, blockquoteDepth == 0, tableDepth == 0 {
                        appendBlock(paragraph(text, links: capture.links))
                    }
                case "blockquote":
                    appendBlock(ContentBlock(
                        kind: .quote,
                        items: [ContentBlockItem(
                            marker: nil, text: text,
                            linkSpans: capture.links.isEmpty ? nil : capture.links
                        )],
                        label: nil
                    ))
                    blockquoteDepth = max(0, blockquoteDepth - 1)
                case "pre": appendBlock(ContentBlock(
                    kind: .code,
                    items: text.components(separatedBy: .newlines).map { ContentBlockItem(marker: nil, text: $0) },
                    label: nil
                ))
                case "figcaption": appendBlock(ContentBlock(
                    kind: .caption,
                    items: [ContentBlockItem(
                        marker: nil, text: text,
                        linkSpans: capture.links.isEmpty ? nil : capture.links
                    )],
                    label: nil
                ))
                case "li":
                    guard let listKind else { continue }
                    let ordinal = listItems.count + 1
                    listItems.append(ContentBlockItem(
                        marker: listKind == .numberedList ? "\(ordinal)." : "•",
                        text: text,
                        linkSpans: capture.links.isEmpty ? nil : capture.links
                    ))
                case "a":
                    // The offset problem: `Capture.text` is raw and gets
                    // whitespace-collapsed later, so an offset recorded during
                    // accumulation would not survive. No index map is needed —
                    // normalization is prefix-stable, and at this instant an
                    // enclosing capture's text IS its prefix plus this label,
                    // so the label's start is just the difference in length.
                    guard let href = capture.attributes["href"],
                          let resolved = absolute(href, from: baseURL) else { continue }
                    for enclosing in captures.indices
                    where linkableTags.contains(captures[enclosing].tag) {
                        let start = normalized(captures[enclosing].text).count - text.count
                        guard start >= 0 else { continue }
                        captures[enclosing].links.append(LinkSpan(
                            range: start..<(start + text.count),
                            destination: .external(url: resolved)
                        ))
                    }
                case "td", "th": tableCells.append(text)
                default: break
                }
            }
        }
        closeSection()
        guard !sections.isEmpty else { throw HTMLImportError.unsupportedHTML(fallbackTitle) }
        let title = chapterTitle ?? articleTitle(from: h1, fallback: fallbackTitle)
        if h1.isEmpty { diagnostics.append("No H1; used supplied title") }
        if sections.contains(where: { $0.blocks.contains(where: { $0.kind == .caption }) }) {
            diagnostics.append("Figures represented by captions; image bytes were not imported")
        }
        return ParsedArticle(
            title: title,
            author: author,
            chapter: StructuredChapter(title: title, sections: sections),
            diagnostics: diagnostics,
            anchors: anchors
        )
    }

    private static func articleTitle(from h1: String, fallback: String) -> String {
        let lines = h1.components(separatedBy: .newlines).map(normalized).filter { !$0.isEmpty }
        return lines.last ?? fallback
    }

    private static func paragraph(_ text: String, links: [LinkSpan] = []) -> ContentBlock {
        ContentBlock(
            kind: .paragraph,
            items: [ContentBlockItem(
                marker: nil, text: text, linkSpans: links.isEmpty ? nil : links
            )],
            label: nil
        )
    }

    /// The blocks a link may live in. `pre` is absent on purpose — a link
    /// inside a listing is not something the reader should be able to follow —
    /// and so are `td`/`th`, whose `columns` have no range companion yet.
    private static let linkableTags: Set<String> = ["p", "blockquote", "figcaption", "li"]

    /// Resolves an href against the article it was found in, so every
    /// destination lives in ONE key space: a bare `#id` becomes
    /// `https://…/ch3.html#id` and can never be confused with the same `#id`
    /// in a different article of the same volume.
    private static func absolute(_ href: String, from baseURL: URL?) -> String? {
        let trimmed = href.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if let baseURL, let resolved = URL(string: trimmed, relativeTo: baseURL) {
            return resolved.absoluteURL.absoluteString
        }
        return URL(string: trimmed) == nil ? nil : trimmed
    }

    private static func ignores(tag: String, attributes: [String: String]) -> Bool {
        if ["script", "style", "nav", "header", "footer"].contains(tag) { return true }
        let classes = attributes["class"]?.lowercased() ?? ""
        return ["banner", "promo", "cross-promotion", "advertisement"].contains { classes.contains($0) }
    }

    private static func voidTag(_ tag: String) -> Bool {
        ["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"].contains(tag)
    }

    // MARK: A small lenient HTML tokeniser

    private static func tokenize(_ html: String, named name: String) throws -> [Token] {
        var tokens: [Token] = []
        var index = html.startIndex
        while index < html.endIndex {
            guard let next = html[index...].firstIndex(of: "<") else {
                tokens.append(.text(decodeEntities(String(html[index...]))))
                break
            }
            if next > index { tokens.append(.text(decodeEntities(String(html[index..<next])))) }
            if html[next...].hasPrefix("<!--") {
                guard let end = html[next...].range(of: "-->") else { throw HTMLImportError.malformedHTML(name) }
                index = end.upperBound
                continue
            }
            guard let end = tagEnd(in: html, from: next) else { throw HTMLImportError.malformedHTML(name) }
            let source = String(html[html.index(after: next)..<end])
            index = html.index(after: end)
            let trimmed = source.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { continue }
            if trimmed.hasPrefix("!") || trimmed.hasPrefix("?") { continue }
            if trimmed.hasPrefix("/") {
                let tag = trimmed.dropFirst().split(whereSeparator: { $0.isWhitespace || $0 == ">" }).first.map(String.init)?.lowercased() ?? ""
                if !tag.isEmpty { tokens.append(.end(tag)) }
                continue
            }
            let (tag, attributes) = startTag(from: trimmed)
            if !tag.isEmpty { tokens.append(.start(tag, attributes)) }
        }
        return tokens
    }

    private static func tagEnd(in html: String, from start: String.Index) -> String.Index? {
        var index = html.index(after: start)
        var quote: Character?
        while index < html.endIndex {
            let character = html[index]
            if let activeQuote = quote {
                if character == activeQuote { quote = nil }
            } else if character == "\"" || character == "'" {
                quote = character
            } else if character == ">" {
                return index
            }
            index = html.index(after: index)
        }
        return nil
    }

    private static func startTag(from source: String) -> (String, [String: String]) {
        let withoutSlash = source.hasSuffix("/") ? String(source.dropLast()) : source
        let parts = withoutSlash.split(maxSplits: 1, whereSeparator: { $0.isWhitespace })
        guard let first = parts.first else { return ("", [:]) }
        let tag = first.lowercased()
        let tail = parts.count > 1 ? String(parts[1]) : ""
        var attributes: [String: String] = [:]
        var index = tail.startIndex
        while index < tail.endIndex {
            while index < tail.endIndex, tail[index].isWhitespace { index = tail.index(after: index) }
            let keyStart = index
            while index < tail.endIndex, !tail[index].isWhitespace, tail[index] != "=" { index = tail.index(after: index) }
            let key = tail[keyStart..<index].lowercased()
            guard !key.isEmpty else { break }
            while index < tail.endIndex, tail[index].isWhitespace { index = tail.index(after: index) }
            guard index < tail.endIndex, tail[index] == "=" else { attributes[key] = ""; continue }
            index = tail.index(after: index)
            while index < tail.endIndex, tail[index].isWhitespace { index = tail.index(after: index) }
            let value: String
            if index < tail.endIndex, tail[index] == "\"" || tail[index] == "'" {
                let quote = tail[index]
                index = tail.index(after: index)
                let start = index
                while index < tail.endIndex, tail[index] != quote { index = tail.index(after: index) }
                value = String(tail[start..<index])
                if index < tail.endIndex { index = tail.index(after: index) }
            } else {
                let start = index
                while index < tail.endIndex, !tail[index].isWhitespace { index = tail.index(after: index) }
                value = String(tail[start..<index])
            }
            attributes[key] = decodeEntities(value)
        }
        return (tag, attributes)
    }

    private static func normalized(_ text: String) -> String {
        text.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
    }

    private static func verbatim(_ text: String) -> String {
        text.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .newlines)
    }

    private static func decodeEntities(_ text: String) -> String {
        var result = text
        let named = ["&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&apos;": "'", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…"]
        for (entity, value) in named { result = result.replacingOccurrences(of: entity, with: value) }
        let pattern = #"&#(x[0-9A-Fa-f]+|[0-9]+);"#
        guard let expression = try? NSRegularExpression(pattern: pattern) else { return result }
        let matches = expression.matches(in: result, range: NSRange(result.startIndex..., in: result)).reversed()
        for match in matches {
            guard let range = Range(match.range(at: 1), in: result) else { continue }
            let raw = String(result[range])
            let scalar: UInt32? = raw.hasPrefix("x")
                ? UInt32(raw.dropFirst(), radix: 16)
                : UInt32(raw)
            guard let scalar, let unicode = UnicodeScalar(scalar), let whole = Range(match.range, in: result) else { continue }
            result.replaceSubrange(whole, with: String(Character(unicode)))
        }
        return result
    }
}
