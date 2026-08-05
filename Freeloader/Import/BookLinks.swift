import Foundation

// MARK: - Links (ticket 48, model half)
//
// A link is the one piece of inline markup whose meaning is a *place*, so
// unlike bold or italic it cannot be flattened into the text and forgotten.
// Two kinds, and the difference is the whole feature: an internal link stays
// inside the book and moves the reading cursor; an external link leaves and
// hands the destination to the system.
//
// Destinations resolve at IMPORT, not at click time. The importer is the only
// place where the heading → (chapter, section) mapping is free — it has just
// decided the split and still holds every heading. Resolving lazily would mean
// either a whole-book scan on the interactive path or a fifth persisted anchor
// space beside the four that already agree on the triple below.

/// Where inside this book a link lands.
///
/// This is the codebase's universal anchor: `Note`, `DiscussionThread`,
/// `SearchHit` and `Checkpoint` all address content with the same triple, and
/// the index space is documented once in `BookSearch.swift`. `wordIndex` is
/// section-relative and counts body words only, exactly as a note's does.
struct BookAnchor: Codable, Hashable, Sendable {
    var chapterIndex: Int
    var sectionIndex: Int
    /// 0 means "the head of this section", which lands on the section's
    /// heading rather than its first word — arriving at a heading should look
    /// like arriving at a heading.
    var wordIndex: Int = 0
}

enum LinkDestination: Codable, Hashable, Sendable {
    /// Leaves the book. Stored as the raw absolute string rather than a `URL`
    /// because a book must stay decodable even if the string later turns out
    /// to be junk; it becomes a `URL` only at activation.
    case external(url: String)
    /// Somewhere in this same book, resolved at import. The raw `fragment`
    /// rides along so a later structural pass — or a re-import — can
    /// re-resolve it without the original source file.
    case internalTarget(anchor: BookAnchor, fragment: String)
}

/// One link's label range inside a `ContentBlockItem`'s text, with where it
/// goes. A `[LinkSpan]` rather than a bare `linkRanges: [Range<Int>]` sibling
/// of `inlineCodeRanges`: a link range means nothing without its destination,
/// and two parallel arrays are two things that can drift apart.
struct LinkSpan: Codable, Hashable, Sendable {
    /// Character range in `ContentBlockItem.text` — the same index space
    /// `inlineCodeRanges` uses, so the two can overlap and both apply.
    var range: Range<Int>
    var destination: LinkDestination
}

enum BookLinks {
    /// Import-time key space. Importers emit every destination as `.external`
    /// carrying whatever string the source wrote, and mint table keys in that
    /// same shape: Markdown mints `"#slug"` and `"file.md#slug"`, HTML mints
    /// absolute `"https://…/ch.html#id"`, PDF mints `pageKey(_:)`.
    typealias AnchorTable = [String: BookAnchor]

    /// A PDF go-to link names a page, not a heading, so it needs a key space
    /// of its own that cannot collide with a real URL.
    static func pageKey(_ page: Int) -> String { "x-freeloader-page:\(page)" }

    /// GitHub's heading-slug rule, which is what a Markdown author writing
    /// `[…](#the-heading)` has in mind: lowercase, drop punctuation, spaces
    /// become hyphens. Underscores and hyphens survive because GitHub keeps
    /// them. Collision suffixes are the caller's job — only the caller knows
    /// document order.
    static func slug(_ heading: String) -> String {
        var slug = ""
        for character in heading.lowercased() {
            if character.isLetter || character.isNumber || character == "-" || character == "_" {
                slug.append(character)
            } else if character == " " || character == "\t" {
                slug.append("-")
            }
        }
        return slug
    }

    /// Appends GitHub's `-1`, `-2` suffix when a document repeats a heading,
    /// mutating the set of slugs already minted.
    static func uniqueSlug(_ heading: String, taken: inout Set<String>) -> String {
        let base = slug(heading)
        guard taken.contains(base) else {
            taken.insert(base)
            return base
        }
        var suffix = 1
        while taken.contains("\(base)-\(suffix)") { suffix += 1 }
        let unique = "\(base)-\(suffix)"
        taken.insert(unique)
        return unique
    }

    /// The scheme whitelist, applied at import AND again at activation.
    /// `javascript:` and `data:` are the reason it exists; an old store may
    /// hold a span written before this check did.
    static func isSafe(_ raw: String) -> Bool {
        guard let scheme = URL(string: raw)?.scheme?.lowercased() else { return false }
        return ["http", "https", "mailto", "file"].contains(scheme)
    }

    /// The single rewrite pass every importer ends with.
    ///
    /// A span whose raw string keys into `anchors` becomes `.internalTarget`.
    /// A span that is a safe absolute URL stays external. Anything else — a
    /// `#fragment` naming no heading, a relative path to a file outside the
    /// book, a `javascript:` payload — is DROPPED, leaving its label as
    /// ordinary prose. A dead link wearing a link's affordance is worse than
    /// no link at all, which is why `LinkDestination` has no `.unresolved`.
    /// `scoped` holds keys that are only meaningful inside one chapter and
    /// would be ambiguous across the book — a bare `#heading` in a folder of
    /// Markdown files, or an `#id` in one article of an HTML volume, means the
    /// heading in *that* file. It is consulted before the book-wide table.
    static func resolvingLinks(
        in book: StructuredBook,
        anchors: AnchorTable,
        scoped: [Int: AnchorTable] = [:]
    ) -> StructuredBook {
        var book = book
        var internalCount = 0
        var externalCount = 0
        var droppedCount = 0

        for chapter in book.chapters.indices {
            for section in book.chapters[chapter].sections.indices {
                for block in book.chapters[chapter].sections[section].blocks.indices {
                    for item in book.chapters[chapter].sections[section].blocks[block].items.indices {
                        let path = \StructuredBook.chapters[chapter].sections[section]
                            .blocks[block].items[item].linkSpans
                        guard let spans = book[keyPath: path] else { continue }
                        var kept: [LinkSpan] = []
                        for span in spans {
                            guard case .external(let raw) = span.destination else {
                                kept.append(span)
                                continue
                            }
                            let table = scoped[chapter]
                            if let anchor = table.flatMap({ self.anchor(for: raw, in: $0) })
                                ?? anchor(for: raw, in: anchors) {
                                kept.append(LinkSpan(
                                    range: span.range,
                                    destination: .internalTarget(anchor: anchor, fragment: raw)
                                ))
                                internalCount += 1
                            } else if isSafe(raw) {
                                kept.append(span)
                                externalCount += 1
                            } else {
                                droppedCount += 1
                            }
                        }
                        book[keyPath: path] = kept.isEmpty ? nil : kept
                    }
                }
            }
        }

        if internalCount + externalCount + droppedCount > 0 {
            book.diagnostics.append(
                "Links: \(internalCount) internal, \(externalCount) external, \(droppedCount) unresolved"
            )
        }
        return book
    }

    /// Looks a raw destination up, forgiving the two ways a source and a table
    /// routinely disagree about the same target: percent-encoding, and the
    /// case of a file name.
    private static func anchor(for raw: String, in anchors: AnchorTable) -> BookAnchor? {
        if let hit = anchors[raw] { return hit }
        if let decoded = raw.removingPercentEncoding, let hit = anchors[decoded] { return hit }
        return anchors[raw.lowercased()]
    }
}
