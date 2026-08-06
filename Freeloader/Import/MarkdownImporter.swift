import Foundation
import SwiftData

/// Errors that belong to Markdown as a source format, rather than pretending a
/// folder or a non-UTF-8 text file is a broken PDF.
enum MarkdownImportError: LocalizedError {
    case unsupportedSource
    case cannotRead(String)
    case notUTF8(String)
    case emptyFile(String)
    case noContentFiles

    var errorDescription: String? {
        switch self {
        case .unsupportedSource:
            "Choose a Markdown file or a folder containing Markdown files."
        case .cannotRead(let name):
            "Freeloader couldn’t read “\(name)”. Check that the file is still available, then try again."
        case .notUTF8(let name):
            "“\(name)” isn’t UTF-8 Markdown. Save it as UTF-8 text, then import that copy."
        case .emptyFile(let name):
            "“\(name)” has no readable Markdown content. Add some text, then try again."
        case .noContentFiles:
            "This folder contains no readable Markdown chapters. Choose a folder with .md files instead."
        }
    }
}

/// The source kind is intentionally carried only while a preparation card is
/// alive. Persisted books remain source-neutral: every downstream feature sees
/// the same `StructuredBook` materialised as Book/Chapter/BookSection.
enum ImportFormat: String, Sendable {
    case pdf
    case markdown
    case html

    static func forURL(_ url: URL) -> ImportFormat? {
        if MarkdownImporter.isMarkdownSource(url) { return .markdown }
        if url.pathExtension.lowercased() == "pdf" { return .pdf }
        return nil
    }
}

/// A deterministic, deliberately small Markdown reader. It handles the block
/// forms the reading model already knows how to render, without adding an SPM
/// dependency just to discard most of a full CommonMark AST.
enum MarkdownImporter {
    private struct Metadata {
        var title: String?
        var author: String?
    }

    private struct Document {
        var url: URL
        var metadata: Metadata
        var tokens: [Token]
    }

    private enum Token {
        case heading(level: Int, title: String)
        case block(ContentBlock)
    }

    @MainActor
    static func importMarkdown(
        at url: URL,
        into context: ModelContext,
        isPreview: Bool = false,
        report: @escaping @Sendable (PreparationStage) -> Void = { _ in }
    ) async throws -> Book {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }

        report(.reading)
        let structured = try await structureOffMain(at: url)
        try Task.checkCancellation()

        // Markdown's block and heading hierarchy was declared by its author;
        // this stage is assembly, never PDF-style inference or repair.
        report(.structuring)
        try Task.checkCancellation()

        // Markdown has no source cover. Reporting this honest no-op keeps the
        // common preparation shape while the generated-cover path takes over.
        report(.cover)
        try Task.checkCancellation()

        report(.saving)
        return try StructuredBookPersistence.persist(
            structured,
            sourceFileName: url.lastPathComponent,
            structureIsDeclared: true,
            isPreview: isPreview,
            into: context
        )
    }

    /// Available to the tiny command-line probe as well as the importer. It is
    /// value-only: no SwiftData and no UI need to be present to inspect a book.
    static func structure(at url: URL) throws -> StructuredBook {
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) else {
            throw MarkdownImportError.cannotRead(url.lastPathComponent)
        }
        if isDirectory.boolValue { return try folderBook(at: url) }
        guard isMarkdownFile(url) else { throw MarkdownImportError.unsupportedSource }
        let document = try readDocument(at: url)
        let fallback = url.deletingPathExtension().lastPathComponent
        let book = singleFileBook(document, fallbackTitle: fallback)
        guard hasContent(book) else { throw MarkdownImportError.emptyFile(url.lastPathComponent) }
        return book
    }

    static func isMarkdownSource(_ url: URL) -> Bool {
        var isDirectory: ObjCBool = false
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory), isDirectory.boolValue {
            return true
        }
        return isMarkdownFile(url)
    }

    private nonisolated static func structureOffMain(at url: URL) async throws -> StructuredBook {
        try Task.checkCancellation()
        let book = try structure(at: url)
        try Task.checkCancellation()
        return book
    }

    // MARK: Files and folder order

    private static func isMarkdownFile(_ url: URL) -> Bool {
        ["md", "markdown", "mdown", "mkdn"].contains(url.pathExtension.lowercased())
    }

    private static func folderBook(at root: URL) throws -> StructuredBook {
        let files = try chapterFiles(in: root)
        guard !files.isEmpty else { throw MarkdownImportError.noContentFiles }
        let documents = try files.map(readDocument(at:))

        var chapters: [StructuredChapter] = []
        var anchors: BookLinks.AnchorTable = [:]
        var scoped: [Int: BookLinks.AnchorTable] = [:]
        for document in documents {
            guard let parsed = folderChapter(from: document) else { continue }
            // Built as chapters land, never from `documents`: a file that
            // yields no sections is skipped and every later index would shift.
            let index = chapters.count
            chapters.append(parsed.chapter)

            // A bare `#heading` means "in this file", so it is scoped to this
            // chapter — two files may legitimately both have an "## Overview".
            var local: BookLinks.AnchorTable = [:]
            for (slug, section) in parsed.anchors {
                local["#" + slug] = BookAnchor(chapterIndex: index, sectionIndex: section)
            }
            scoped[index] = local

            // Cross-file references name the file, in the several spellings a
            // Markdown author actually writes.
            for name in fileKeys(for: document.url, root: root) {
                anchors[name] = BookAnchor(chapterIndex: index, sectionIndex: 0)
                for (slug, section) in parsed.anchors {
                    anchors[name + "#" + slug] = BookAnchor(
                        chapterIndex: index, sectionIndex: section
                    )
                }
            }
        }
        guard !chapters.isEmpty else { throw MarkdownImportError.noContentFiles }

        let readme = documents.first { $0.url.deletingPathExtension().lastPathComponent.lowercased() == "readme" }
        let title = readme?.metadata.title
            ?? firstH1(in: readme)
            ?? root.lastPathComponent
        let author = readme?.metadata.author
            ?? documents.compactMap { $0.metadata.author }.first
        let book = StructuredBook(title: title, author: author, chapters: chapters, diagnostics: [
            "Markdown folder: \(documents.count) content files",
            "Declared hierarchy: \(chapters.count) chapters, \(chapters.map(\.sections.count).reduce(0, +)) sections"
        ])
        guard hasContent(book) else { throw MarkdownImportError.noContentFiles }
        return BookLinks.resolvingLinks(in: book, anchors: anchors, scoped: scoped)
    }

    /// The spellings of one chapter file a cross-file link may use: its name,
    /// the `./` form, and its path relative to the folder root. Lowercased
    /// twins are minted because a link's case and a file's case disagree far
    /// more often than they should.
    private static func fileKeys(for url: URL, root: URL) -> [String] {
        let name = url.lastPathComponent
        let relative = relativePath(url, root: root)
        let keys = [name, "./" + name, relative, "./" + relative]
        return Array(Set(keys + keys.map { $0.lowercased() }))
    }

    private static func chapterFiles(in root: URL) throws -> [URL] {
        let manager = FileManager.default
        let keys: Set<URLResourceKey> = [.isDirectoryKey, .isRegularFileKey, .isHiddenKey]
        guard let enumerator = manager.enumerator(
            at: root,
            includingPropertiesForKeys: Array(keys),
            options: [.skipsHiddenFiles]
        ) else { throw MarkdownImportError.cannotRead(root.lastPathComponent) }

        var files: [URL] = []
        while let candidate = enumerator.nextObject() as? URL {
            let values = try? candidate.resourceValues(forKeys: keys)
            if values?.isDirectory == true {
                if ignoredDirectory(candidate.lastPathComponent) { enumerator.skipDescendants() }
                continue
            }
            guard values?.isRegularFile != false, isMarkdownFile(candidate), !ignoredFile(candidate) else {
                continue
            }
            files.append(candidate)
        }
        let alphabetic = files.sorted { naturalPath($0, root: root) < naturalPath($1, root: root) }
        return declaredOrder(in: root, candidates: alphabetic)
    }

    private static func ignoredDirectory(_ name: String) -> Bool {
        [".git", ".build", "node_modules", "vendor", "pods", "deriveddata", "build", "dist"]
            .contains(name.lowercased())
    }

    private static func ignoredFile(_ url: URL) -> Bool {
        let base = url.deletingPathExtension().lastPathComponent.lowercased()
        return ["license", "licence", "contributing", "code_of_conduct", "security", "changelog", "summary"]
            .contains(base)
    }

    /// `mkdocs.yml` and mdBook's `SUMMARY.md` are both a source of declared
    /// order. This intentionally parses only their Markdown-path references;
    /// a full YAML dependency would buy no more ordering information here.
    private static func declaredOrder(in root: URL, candidates: [URL]) -> [URL] {
        let names = ["mkdocs.yml", "mkdocs.yaml", "SUMMARY.md"]
        for name in names {
            let control = root.appendingPathComponent(name)
            guard let text = try? String(contentsOf: control, encoding: .utf8) else { continue }
            let references = markdownReferences(in: text)
            let ordered = resolve(references, in: root, candidates: candidates)
            if !ordered.isEmpty {
                let used = Set(ordered.map { $0.standardizedFileURL.path })
                return ordered + candidates.filter { !used.contains($0.standardizedFileURL.path) }
            }
        }
        return candidates
    }

    private static func markdownReferences(in text: String) -> [String] {
        var references: [String] = []
        for line in text.components(separatedBy: .newlines) {
            for token in line.split(whereSeparator: { " \t\"':()[],".contains($0) }) {
                let path = String(token).split(separator: "#", maxSplits: 1).first.map(String.init) ?? ""
                if ["md", "markdown", "mdown", "mkdn"].contains(
                    URL(fileURLWithPath: path).pathExtension.lowercased()
                ) {
                    references.append(path)
                }
            }
        }
        return references
    }

    private static func resolve(_ references: [String], in root: URL, candidates: [URL]) -> [URL] {
        var result: [URL] = []
        for reference in references {
            let cleaned = reference.hasPrefix("./") ? String(reference.dropFirst(2)) : reference
            guard let match = candidates.first(where: {
                let relative = relativePath($0, root: root)
                return relative == cleaned || relative.hasSuffix("/" + cleaned)
            }), !result.contains(where: { $0.standardizedFileURL == match.standardizedFileURL })
            else { continue }
            result.append(match)
        }
        return result
    }

    private static func naturalPath(_ url: URL, root: URL) -> String {
        let path = relativePath(url, root: root).lowercased()
        let name = url.lastPathComponent.lowercased()
        // In an unconfigured repository README is the conventional front door;
        // let it precede numbered chapter files instead of stranding the book
        // title and introduction at the end of the reader.
        if name == "readme.md" || name == "readme.markdown" { return "0:\(path)" }
        let digits = name.prefix { $0.isNumber }
        guard let number = Int(digits), !digits.isEmpty else { return "2:\(path)" }
        return String(format: "1:%012d:%@", number, path)
    }

    private static func relativePath(_ url: URL, root: URL) -> String {
        let rootPath = root.standardizedFileURL.path + "/"
        let path = url.standardizedFileURL.path
        return path.hasPrefix(rootPath) ? String(path.dropFirst(rootPath.count)) : path
    }

    // MARK: Reading and block parsing

    private static func readDocument(at url: URL) throws -> Document {
        let data: Data
        do { data = try Data(contentsOf: url) }
        catch { throw MarkdownImportError.cannotRead(url.lastPathComponent) }
        guard var text = String(data: data, encoding: .utf8) else {
            throw MarkdownImportError.notUTF8(url.lastPathComponent)
        }
        if text.hasPrefix("\u{FEFF}") { text.removeFirst() }
        let (metadata, body) = frontMatter(from: text)
        return Document(url: url, metadata: metadata, tokens: tokens(in: body))
    }

    private static func frontMatter(from text: String) -> (Metadata, String) {
        var lines = text.components(separatedBy: .newlines)
        guard lines.first?.trimmingCharacters(in: .whitespacesAndNewlines) == "---" else {
            return (Metadata(), text)
        }
        guard let end = lines.dropFirst().firstIndex(where: {
            $0.trimmingCharacters(in: .whitespacesAndNewlines) == "---"
                || $0.trimmingCharacters(in: .whitespacesAndNewlines) == "..."
        }) else { return (Metadata(), text) }
        var metadata = Metadata()
        for line in lines[1..<end] {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let key = line[..<colon].trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            let value = line[line.index(after: colon)...]
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .trimmingCharacters(in: CharacterSet(charactersIn: "\"'"))
            guard !value.isEmpty else { continue }
            if key == "title" { metadata.title = value }
            if key == "author" { metadata.author = value }
        }
        lines.removeSubrange(...end)
        return (metadata, lines.joined(separator: "\n"))
    }

    private static func tokens(in text: String) -> [Token] {
        let lines = text.components(separatedBy: .newlines)
        var tokens: [Token] = []
        var index = 0
        while index < lines.count {
            let line = lines[index]
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty || isRule(trimmed) { index += 1; continue }
            if let heading = heading(in: line) {
                if heading.level <= 3 { tokens.append(.heading(level: heading.level, title: heading.title)) }
                else { tokens.append(.block(paragraph(heading.title))) }
                index += 1
                continue
            }
            if let delimiter = fence(in: trimmed) {
                index += 1
                var code: [ContentBlockItem] = []
                while index < lines.count, fence(in: lines[index].trimmingCharacters(in: .whitespaces)) != delimiter {
                    code.append(ContentBlockItem(marker: nil, text: lines[index]))
                    index += 1
                }
                if index < lines.count { index += 1 }
                tokens.append(.block(ContentBlock(kind: .code, items: code, label: nil)))
                continue
            }
            if let alt = imageAlt(from: trimmed) {
                tokens.append(.block(ContentBlock(
                    kind: .caption, items: [ContentBlockItem(marker: nil, text: alt)], label: nil
                )))
                index += 1
                continue
            }
            if trimmed.hasPrefix(">") {
                var quote: [String] = []
                while index < lines.count {
                    let candidate = lines[index].trimmingCharacters(in: .whitespaces)
                    guard candidate.hasPrefix(">") else { break }
                    let body = candidate.dropFirst().trimmingCharacters(in: .whitespaces)
                    if !body.isEmpty { quote.append(body) }
                    index += 1
                }
                let value = quote.joined(separator: " ")
                if !value.isEmpty { tokens.append(.block(ContentBlock(
                    kind: .quote, items: [inlineItem(value)], label: nil
                ))) }
                continue
            }
            if let first = listItem(in: line) {
                let numbered = first.numbered
                var items: [ContentBlockItem] = []
                while index < lines.count {
                    if let item = listItem(in: lines[index]), item.numbered == numbered {
                        var parsed = inlineItem(item.text)
                        parsed.marker = numbered ? item.marker : "•"
                        items.append(parsed)
                        index += 1
                    } else if !lines[index].trimmingCharacters(in: .whitespaces).isEmpty,
                              !items.isEmpty,
                              heading(in: lines[index]) == nil {
                        let continuation = inlineItem(lines[index].trimmingCharacters(in: .whitespaces))
                        let oldCount = items[items.count - 1].text.count
                        items[items.count - 1].text += " " + continuation.text
                        if let ranges = continuation.inlineCodeRanges {
                            let shifted = ranges.map {
                                ($0.lowerBound + oldCount + 1)..<($0.upperBound + oldCount + 1)
                            }
                            items[items.count - 1].inlineCodeRanges =
                                (items[items.count - 1].inlineCodeRanges ?? []) + shifted
                        }
                        if let spans = continuation.linkSpans {
                            let shifted = spans.map { span in
                                let lower = span.range.lowerBound + oldCount + 1
                                let upper = span.range.upperBound + oldCount + 1
                                return LinkSpan(range: lower..<upper, destination: span.destination)
                            }
                            items[items.count - 1].linkSpans =
                                (items[items.count - 1].linkSpans ?? []) + shifted
                        }
                        index += 1
                    } else { break }
                }
                tokens.append(.block(ContentBlock(
                    kind: numbered ? .numberedList : .bulletList, items: items, label: nil
                )))
                continue
            }
            if index + 1 < lines.count, looksLikeTableRow(trimmed), isTableSeparator(lines[index + 1]) {
                let headers = tableCells(trimmed)
                var rows: [[String]] = []
                index += 2
                while index < lines.count, looksLikeTableRow(lines[index].trimmingCharacters(in: .whitespaces)) {
                    rows.append(tableCells(lines[index].trimmingCharacters(in: .whitespaces)))
                    index += 1
                }
                let items = [ContentBlockItem(
                    marker: nil, text: headers.joined(separator: " / "), columns: headers
                )] + rows.map { row in
                    let padded = normalizedTableRow(row, columnCount: headers.count)
                    let labels = zip(headers, padded).map { "\($0): \($1)" }
                    return ContentBlockItem(
                        marker: nil, text: labels.joined(separator: " / "), columns: padded
                    )
                }
                tokens.append(.block(ContentBlock(
                    kind: .table, items: items, label: nil
                )))
                continue
            }
            var paragraphLines: [String] = []
            while index < lines.count {
                let candidate = lines[index]
                let candidateTrimmed = candidate.trimmingCharacters(in: .whitespaces)
                if candidateTrimmed.isEmpty || isRule(candidateTrimmed) || heading(in: candidate) != nil
                    || fence(in: candidateTrimmed) != nil || candidateTrimmed.hasPrefix(">")
                    || listItem(in: candidate) != nil
                    || (index + 1 < lines.count && looksLikeTableRow(candidateTrimmed) && isTableSeparator(lines[index + 1])) {
                    break
                }
                paragraphLines.append(candidateTrimmed)
                index += 1
            }
            let value = paragraphLines.filter { !$0.isEmpty }.joined(separator: " ")
            if !value.isEmpty { tokens.append(.block(paragraph(value))) }
            else { index += 1 }
        }
        return tokens
    }

    private static func singleFileBook(_ document: Document, fallbackTitle: String) -> StructuredBook {
        let title = document.metadata.title ?? firstH1(in: document) ?? fallbackTitle
        let h1Count = document.tokens.reduce(into: 0) {
            if case .heading(level: 1, _) = $1 { $0 += 1 }
        }
        let hasH2 = document.tokens.contains {
            if case .heading(level: 2, _) = $0 { return true }
            return false
        }
        // A single-file article normally has one H1 document title and H2
        // major sections. Those H2s are useful outline destinations, so they
        // become chapters. Multi-H1 manuscripts retain H1 chapters.
        let chapterLevel = h1Count <= 1 && hasH2 ? 2 : 1
        var chapters: [StructuredChapter] = []
        var chapter = StructuredChapter(title: title, sections: [])
        var section = StructuredSection(title: nil, blocks: [])
        var consumedFirstH1 = false

        // Anchors are STAGED rather than written directly, because a chapter
        // or section with no blocks is discarded below and its index would
        // then belong to whatever lands there next. A slug commits only once
        // the thing it names is actually part of the book.
        var anchors: BookLinks.AnchorTable = [:]
        var taken: Set<String> = []
        var pendingSection: [String] = []
        var pendingChapter: [(slug: String, section: Int)] = []

        func closeSection() {
            if !section.blocks.isEmpty || section.title != nil {
                pendingChapter += pendingSection.map { ($0, chapter.sections.count) }
                chapter.sections.append(section)
            }
            pendingSection = []
            section = StructuredSection(title: nil, blocks: [])
        }
        func closeChapter() {
            closeSection()
            if !chapter.sections.isEmpty {
                for pending in pendingChapter {
                    anchors["#" + pending.slug] = BookAnchor(
                        chapterIndex: chapters.count, sectionIndex: pending.section
                    )
                }
                chapters.append(chapter)
            }
            pendingChapter = []
        }

        for token in document.tokens {
            switch token {
            case .heading(let level, let heading):
                let slug = BookLinks.uniqueSlug(heading, taken: &taken)
                if level < chapterLevel {
                    if !consumedFirstH1, chapter.sections.isEmpty, section.blocks.isEmpty {
                        chapter.title = heading
                        consumedFirstH1 = true
                        pendingChapter.append((slug, 0))
                    } else {
                        closeChapter()
                        chapter = StructuredChapter(title: heading, sections: [])
                        pendingChapter.append((slug, 0))
                    }
                } else if level == chapterLevel {
                    closeChapter()
                    chapter = StructuredChapter(title: heading, sections: [])
                    pendingChapter.append((slug, 0))
                } else {
                    closeSection()
                    section.title = heading
                    pendingSection.append(slug)
                }
            case .block(let block): section.blocks.append(block)
            }
        }
        closeChapter()
        let book = StructuredBook(
            title: title,
            author: document.metadata.author,
            chapters: chapters,
            diagnostics: ["Markdown file: \(document.url.lastPathComponent)", "Declared hierarchy: \(chapters.count) chapters"]
        )
        return BookLinks.resolvingLinks(in: book, anchors: anchors)
    }

    /// Returns the chapter and, beside it, every heading slug this file
    /// declared mapped to the section it opens. The slugs are chapter-relative
    /// because only `folderBook` knows which chapter index this file ends up
    /// at — files that yield no sections are dropped.
    private static func folderChapter(
        from document: Document
    ) -> (chapter: StructuredChapter, anchors: [String: Int])? {
        let fallback = document.url.deletingPathExtension().lastPathComponent
        let title = document.metadata.title ?? firstH1(in: document) ?? fallback
        var sections: [StructuredSection] = []
        var section = StructuredSection(title: nil, blocks: [])
        var consumedFirstH1 = false
        var anchors: [String: Int] = [:]
        var taken: Set<String> = []
        var pendingSection: [String] = []
        func closeSection() {
            if !section.blocks.isEmpty || section.title != nil {
                for slug in pendingSection { anchors[slug] = sections.count }
                sections.append(section)
            }
            pendingSection = []
            section = StructuredSection(title: nil, blocks: [])
        }
        for token in document.tokens {
            switch token {
            case .heading(let level, let heading):
                let slug = BookLinks.uniqueSlug(heading, taken: &taken)
                if level == 1, !consumedFirstH1, section.blocks.isEmpty, sections.isEmpty {
                    consumedFirstH1 = true
                    // The file's own H1 names the chapter, so it addresses the
                    // top of the file rather than any section within it.
                    anchors[slug] = 0
                } else {
                    closeSection()
                    section.title = heading
                    pendingSection.append(slug)
                }
            case .block(let block): section.blocks.append(block)
            }
        }
        closeSection()
        guard !sections.isEmpty else { return nil }
        return (StructuredChapter(title: title, sections: sections), anchors)
    }

    private static func firstH1(in document: Document?) -> String? {
        guard let document else { return nil }
        for token in document.tokens {
            if case .heading(level: 1, let title) = token { return title }
        }
        return nil
    }

    private static func hasContent(_ book: StructuredBook) -> Bool {
        book.chapters.contains { $0.sections.contains { !$0.blocks.isEmpty } }
    }

    private static func paragraph(_ text: String) -> ContentBlock {
        ContentBlock(kind: .paragraph, items: [inlineItem(text)], label: nil)
    }

    private static func heading(in line: String) -> (level: Int, title: String)? {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        var level = 0
        for character in trimmed {
            guard character == "#" else { break }
            level += 1
        }
        guard (1...6).contains(level), trimmed.count > level,
              trimmed.dropFirst(level).first?.isWhitespace == true else { return nil }
        let raw = trimmed.dropFirst(level).trimmingCharacters(in: .whitespaces)
        let title = raw.replacingOccurrences(of: #"\s+#+$"#, with: "", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        return title.isEmpty ? nil : (level, stripInline(title))
    }

    private static func fence(in line: String) -> Character? {
        if line.hasPrefix("```") { return "`" }
        if line.hasPrefix("~~~") { return "~" }
        return nil
    }

    private static func listItem(in line: String) -> (marker: String, text: String, numbered: Bool)? {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return nil }
        if let first = trimmed.first, "-*+".contains(first), trimmed.dropFirst().first?.isWhitespace == true {
            return (String(first), String(trimmed.dropFirst()).trimmingCharacters(in: .whitespaces), false)
        }
        let digits = trimmed.prefix { $0.isNumber }
        guard !digits.isEmpty, let punctuation = trimmed.dropFirst(digits.count).first,
              punctuation == "." || punctuation == ")",
              trimmed.dropFirst(digits.count + 1).first?.isWhitespace == true else { return nil }
        let marker = String(digits) + String(punctuation)
        return (marker, String(trimmed.dropFirst(marker.count)).trimmingCharacters(in: .whitespaces), true)
    }

    private static func isRule(_ line: String) -> Bool {
        let compact = line.filter { !$0.isWhitespace }
        guard compact.count >= 3, let first = compact.first, "*-_".contains(first) else { return false }
        return compact.allSatisfy { $0 == first }
    }

    private static func imageAlt(from line: String) -> String? {
        guard line.hasPrefix("!["), let close = line.firstIndex(of: "]") else { return nil }
        let after = line[line.index(after: close)...].trimmingCharacters(in: .whitespaces)
        guard after.hasPrefix("("), after.hasSuffix(")") else { return nil }
        let alt = String(line[line.index(line.startIndex, offsetBy: 2)..<close])
        return stripInline(alt).trimmingCharacters(in: .whitespaces)
    }

    private static func looksLikeTableRow(_ line: String) -> Bool {
        line.filter { $0 == "|" }.count >= 1
    }

    private static func isTableSeparator(_ line: String) -> Bool {
        let compact = line.filter { !$0.isWhitespace && $0 != "|" }
        return compact.count >= 3 && compact.allSatisfy { $0 == "-" || $0 == ":" }
    }

    private static func tableCells(_ line: String) -> [String] {
        line.split(separator: "|", omittingEmptySubsequences: true)
            .map { stripInline($0.trimmingCharacters(in: .whitespaces)) }
    }

    private static func normalizedTableRow(_ cells: [String], columnCount: Int) -> [String] {
        guard columnCount > 0 else { return cells }
        if cells.count >= columnCount { return Array(cells.prefix(columnCount)) }
        return cells + Array(repeating: "", count: columnCount - cells.count)
    }

    /// Three kinds of markup survive import: inline code, whose character
    /// ranges change how technical prose must be read; links, whose
    /// destinations are a place the reader can go (ticket 48); and strong
    /// emphasis (`**…**`/`__…__`), because an author who bolds a word means
    /// something by it — the renderer keeps it bold and lets the bionic
    /// anchoring stand down over those characters. Italic and strikethrough
    /// decoration is still erased.
    private struct ParsedInline {
        var text: String
        var codeRanges: [Range<Int>]
        /// Every destination starts life `.external` carrying the raw href.
        /// `BookLinks.resolvingLinks` rewrites the book-internal ones once the
        /// chapter split — and therefore the anchor table — exists.
        var links: [LinkSpan]
        /// Character ranges the author wrote as strong (bold) emphasis.
        var strong: [Range<Int>]
    }

    /// Removes Markdown decoration while retaining the exact character ranges
    /// that were enclosed in backticks. This keeps the persisted text clean
    /// for search/copy and gives the renderer enough information to restore a
    /// real inline-code treatment.
    /// Links are matched structurally rather than by regex, because a link's
    /// label is Markdown in its own right and very often holds inline code —
    /// ``[`sysctl(3)`](https://…)`` is the ordinary way to cite a man page.
    /// Splitting on backticks first left the `[` in one fragment and the
    /// `](url)` in another, so no per-fragment regex could ever see a whole
    /// link and the raw syntax reached the page.
    private static func parseInline(_ text: String) -> ParsedInline {
        var output = ""
        var ranges: [Range<Int>] = []
        var links: [LinkSpan] = []
        var strong: [Range<Int>] = []
        // Non-code text accrues here so emphasis is stripped from whole runs
        // rather than from fragments a code span happened to cut in half.
        var literal = ""
        func flushLiteral() {
            guard !literal.isEmpty else { return }
            let stripped = stripInlineDecoration(literal)
            let base = output.count
            output += stripped.text
            strong.append(contentsOf: stripped.strong.map {
                (base + $0.lowerBound)..<(base + $0.upperBound)
            })
            literal = ""
        }

        let chars = Array(text)
        var index = 0
        while index < chars.count {
            let char = chars[index]
            if char == "`", let close = chars[(index + 1)...].firstIndex(of: "`") {
                flushLiteral()
                let code = String(chars[(index + 1)..<close])
                let start = output.count
                output += code
                if !code.isEmpty { ranges.append(start..<(start + code.count)) }
                index = close + 1
                continue
            }
            // An image's alt text reads the same as a link's label.
            let bracket = char == "!" && index + 1 < chars.count ? index + 1 : index
            let isImage = bracket != index
            if chars[bracket] == "[", let link = linkParts(chars, from: bracket) {
                flushLiteral()
                let label = parseInline(String(link.label))
                let base = output.count
                output += label.text
                ranges.append(contentsOf: label.codeRanges.map {
                    (base + $0.lowerBound)..<(base + $0.upperBound)
                })
                strong.append(contentsOf: label.strong.map {
                    (base + $0.lowerBound)..<(base + $0.upperBound)
                })
                // A nested link inside a label is pathological but legal; its
                // spans rebase exactly like the code ranges above.
                links.append(contentsOf: label.links.map {
                    LinkSpan(
                        range: (base + $0.range.lowerBound)..<(base + $0.range.upperBound),
                        destination: $0.destination
                    )
                })
                // An image's destination points at bytes the importer never
                // read, so it gets no span — only its alt text survives.
                let destination = linkDestination(String(link.destination))
                if !isImage, !destination.isEmpty, output.count > base {
                    links.append(LinkSpan(
                        range: base..<output.count, destination: .external(url: destination)
                    ))
                }
                index = link.end
                continue
            }
            literal.append(char)
            index += 1
        }
        flushLiteral()
        return ParsedInline(
            text: output, codeRanges: ranges, links: links, strong: strong
        )
    }

    /// Strips the optional title from a Markdown destination —
    /// `(https://example.com "Why this matters")` — and the angle brackets of
    /// the `<…>` form. Whatever remains is the raw href, resolved later.
    private static func linkDestination(_ raw: String) -> String {
        var value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        // The title is separated by whitespace and quoted; a real URL cannot
        // contain an unescaped space, so the first one ends the destination.
        if let space = value.firstIndex(where: { $0 == " " || $0 == "\t" || $0 == "\n" }) {
            value = String(value[..<space])
        }
        if value.hasPrefix("<"), value.hasSuffix(">"), value.count >= 2 {
            value = String(value.dropFirst().dropLast())
        }
        return value
    }

    /// Matches `[label](destination)` starting at the `[` in `open`. Brackets
    /// and parens are counted rather than scanned for, so a nested `[…]` in
    /// the label and a `(…)` inside the URL both survive. Returns nil when
    /// what follows is not a link, leaving the `[` to stand as literal text.
    private static func linkParts(
        _ chars: [Character], from open: Int
    ) -> (label: ArraySlice<Character>, destination: ArraySlice<Character>, end: Int)? {
        var depth = 0
        var close = -1
        for index in open..<chars.count {
            if chars[index] == "[" { depth += 1 }
            else if chars[index] == "]" {
                depth -= 1
                if depth == 0 { close = index; break }
            }
        }
        guard close > open, close + 1 < chars.count, chars[close + 1] == "(" else {
            return nil
        }
        var parens = 0
        for index in (close + 1)..<chars.count {
            if chars[index] == "(" { parens += 1 }
            else if chars[index] == ")" {
                parens -= 1
                if parens == 0 {
                    // The same balanced scan that finds the end also delimits
                    // the destination, so a URL containing `(…)` survives.
                    return (chars[(open + 1)..<close], chars[(close + 2)..<index], index + 1)
                }
            }
        }
        return nil
    }

    private static func inlineItem(_ text: String) -> ContentBlockItem {
        let parsed = parseInline(text)
        return ContentBlockItem(
            marker: nil,
            text: parsed.text,
            inlineCodeRanges: parsed.codeRanges.isEmpty ? nil : parsed.codeRanges,
            linkSpans: parsed.links.isEmpty ? nil : parsed.links,
            strongRanges: parsed.strong.isEmpty ? nil : parsed.strong
        )
    }

    private static func stripInline(_ text: String) -> String {
        parseInline(text).text
    }

    /// Strips decoration from one non-code run, keeping the character ranges
    /// the author marked strong. Single-marker emphasis and strikethrough are
    /// dropped first — neither pattern can touch a doubled marker (`[^*\n]+`
    /// cannot cross a `*`, and `_` is `\w`, so `__` fails both lookarounds) —
    /// which leaves the strong walk free to measure ranges against final text.
    private static func stripInlineDecoration(
        _ text: String
    ) -> (text: String, strong: [Range<Int>]) {
        var cleaned = text
        cleaned = cleaned.replacingOccurrences(
            of: #"(?<!\*)\*([^*\n]+)\*(?!\*)"#, with: "$1", options: .regularExpression
        )
        cleaned = cleaned.replacingOccurrences(
            of: #"(?<!\w)_([^_\n]+)_(?!\w)"#, with: "$1", options: .regularExpression
        )
        cleaned = cleaned.replacingOccurrences(of: "~~", with: "")
        cleaned = cleaned.replacingOccurrences(of: "`", with: "")

        var output = ""
        var strong: [Range<Int>] = []
        let chars = Array(cleaned)
        var index = 0
        func doubled(at i: Int) -> Character? {
            guard i + 1 < chars.count, chars[i] == chars[i + 1],
                  chars[i] == "*" || chars[i] == "_" else { return nil }
            return chars[i]
        }
        while index < chars.count {
            guard let mark = doubled(at: index) else {
                output.append(chars[index])
                index += 1
                continue
            }
            var close = index + 2
            while close + 1 < chars.count,
                  !(chars[close] == mark && chars[close + 1] == mark) {
                close += 1
            }
            guard close + 1 < chars.count,
                  chars[close] == mark, chars[close + 1] == mark else {
                // Unpaired within this run (a code span or link may have cut
                // the pair in half) — the markers vanish, as they always did.
                index += 2
                continue
            }
            // A nested doubled marker inside the span would stay literal;
            // erase it and keep the whole span strong.
            let span = String(chars[(index + 2)..<close])
                .replacingOccurrences(of: "**", with: "")
                .replacingOccurrences(of: "__", with: "")
            let start = output.count
            output += span
            if !span.isEmpty { strong.append(start..<output.count) }
            index = close + 2
        }
        return (output, strong)
    }
}
