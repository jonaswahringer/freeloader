import Foundation
import SwiftData

// The LLM structure pass — ticket 32.
//
// Ticket 20 built the block renderer and measured its own detector failing on
// the user's real library, then shipped anyway and named this as the upgrade
// path. The census that finally forced it: 1417 paragraph / 200 box / 189 code
// / 115 numberedList / 7 bulletList / **0 quote** across 228 sections. The
// italic-serif quote treatment ticket 20 designed had never once been on
// screen, because its detector keys on an italic font trait that PDFKit's font
// substitution erases across all 352 pages of the book in question.
//
// The shape of the fix follows ticket 26's precedent exactly — *local and
// deterministic as the base, the LLM as an upgrade that is never a
// prerequisite*. So this pass does NOT re-type the book. It re-types the
// **ambiguous middle**: the blocks whose heuristic verdict rests on a signal
// that is known to be unreliable. A confident heuristic is left alone, which
// keeps the call count proportional to the doubt rather than to the book.
//
// The safety property that makes it shippable: this pass can only ever
// *re-label* a block, or move text it has verified is verbatim present. It can
// never invent, rewrite, or drop prose — see `applied(to:)`. Ticket 20's bar
// was "wrong-but-plausible type, never wrong content", and it passed that bar
// while being useless; the bar here is the same one plus a census that would
// have caught the uselessness.

/// One block the heuristics were not confident about.
private struct StructureCandidate: Sendable {
    let chapter: Int
    let section: Int
    let block: Int
    /// What the heuristics guessed, and why we doubt it.
    let heuristicKind: ContentBlockKind
    let reason: Reason
    let text: String
    /// First line of the block that follows, which is where a merged
    /// attribution ends up (the ticket-06 epigraph bug).
    let following: String?

    enum Reason: String, Sendable {
        /// A short standalone paragraph opening a section — the epigraph shape.
        /// Cannot be told from body prose without the italics PDFKit ate.
        case openingParagraph
        /// A box detected purely by a small-font band, which is also exactly
        /// where footnotes live. Ticket 20 recorded this over-firing on DDIA.
        case unlabelledBox
        /// List-shaped but possibly front matter — a table of contents is
        /// structurally a numbered list and semantically not one.
        case listShaped
    }
}

/// Verdicts the model may return. Deliberately a small, closed set: the pass
/// exists to resolve specific confusions, not to hand the model the whole
/// typology and hope.
private struct StructureVerdict: Codable, Sendable {
    let id: Int
    let kind: String
    /// For a quote: the citation, which is usually glued to the FOLLOWING
    /// block ("King Lear 1.4 There's an old(ish) joke about…"). Only ever
    /// applied when it is a verbatim prefix of that block — see `applied`.
    let attribution: String?
}

private struct StructurePayload: Codable, Sendable {
    let verdicts: [StructureVerdict]
}

enum StructurePass {
    /// Kinds the model is allowed to choose between.
    private static let allowedKinds: [ContentBlockKind] = [
        .paragraph, .quote, .box, .numberedList, .bulletList, .code
    ]

    /// Longest candidate text sent to the model. Epigraphs and callout openers
    /// are short by nature; anything longer is being sent for its shape, and
    /// the shape is legible in the first few hundred characters.
    private static let previewLimit = 600
    /// Hard ceiling on candidates per call.
    ///
    /// Batching is **per chapter**, not per N — and that was settled by
    /// measurement after a wrong turn worth recording. Per-call cost is almost
    /// entirely fixed (~$0.05 and 47–88s for a ~5K-token prompt, i.e. roughly
    /// 50K tokens of Claude Code CLI overhead per invocation), which argues for
    /// enormous batches. So the batch was raised to 60 — and **recall
    /// collapsed**: over a whole book that setting found 9 quotes but missed
    /// the flagship King Lear epigraph, whose exact text is quoted in this
    /// file's own prompt. Re-run as a single 5-candidate chapter batch, the
    /// same model caught it, attribution and all, in 23 seconds.
    ///
    /// Cheaper per candidate is not cheaper per *correct answer*. A chapter is
    /// also the unit the refiner writes back in, so this is the seam that was
    /// already there.
    private static let batchLimit = 30
    /// Longest a section's opening paragraph may be and still be suspected of
    /// being an epigraph. Tuned against the real book, not guessed: at 320
    /// characters this fired on 191 of 237 sections — questioning 80% of the
    /// book's openings, which is both wasteful and risky, since every
    /// unnecessary candidate is one more chance for the model to re-type
    /// something that was already correct. See the ticket for the sweep.
    private static let epigraphLimit = 150

    /// Re-type the ambiguous blocks of a freshly structured book.
    ///
    /// Returns the book unchanged on every failure path: Claude unavailable,
    /// rate-limited, malformed output, a verdict that fails validation. This
    /// follows `SubjectClassifier`/`WikiGenerator` — the heuristic result is
    /// always a shippable book, and the LLM is strictly additive.
    static func refined(
        _ book: StructuredBook,
        report: @Sendable (Int, Int) -> Void = { _, _ in }
    ) async -> StructuredBook {
        guard ClaudeService.shared.isAvailable else { return book }
        let candidates = self.candidates(in: book)
        guard !candidates.isEmpty else { return book }

        var result = book
        // One call per chapter (split only if a chapter is unusually dense),
        // which keeps each prompt short enough to be answered carefully.
        var batches: [[StructureCandidate]] = []
        for chapter in Set(candidates.map(\.chapter)).sorted() {
            let group = candidates.filter { $0.chapter == chapter }
            batches.append(contentsOf: stride(from: 0, to: group.count, by: batchLimit).map {
                Array(group[$0..<min($0 + batchLimit, group.count)])
            })
        }
        for (i, batch) in batches.enumerated() {
            report(i, batches.count)
            guard let verdicts = await classify(batch) else { continue }
            result = applied(verdicts, for: batch, to: result)
        }
        return result
    }

    // MARK: Candidate selection (deterministic, free)

    /// How much of a book this pass would actually question, by reason.
    ///
    /// Ticket 32 decision 5 asked for a quality bar that would have caught
    /// ticket 20's silent uselessness. A census is that bar, and it is only
    /// meaningful if the *cost* side is visible too — this is what says how
    /// many calls a book will make before one is made.
    static func census(of book: StructuredBook) -> [String: Int] {
        var counts: [String: Int] = [:]
        for candidate in candidates(in: book) {
            counts[candidate.reason.rawValue, default: 0] += 1
        }
        counts["batches"] = Int(
            (Double(counts.values.reduce(0, +)) / Double(batchLimit)).rounded(.up)
        )
        return counts
    }

    /// The ambiguous middle. Everything not selected here keeps its heuristic
    /// verdict and costs nothing.
    private static func candidates(in book: StructuredBook) -> [StructureCandidate] {
        var result: [StructureCandidate] = []
        for (ci, chapter) in book.chapters.enumerated() {
            for (si, section) in chapter.sections.enumerated() {
                for (bi, block) in section.blocks.enumerated() {
                    guard let reason = doubt(about: block, at: bi) else { continue }
                    let text = block.items.map(\.text).joined(separator: " ")
                    result.append(StructureCandidate(
                        chapter: ci, section: si, block: bi,
                        heuristicKind: block.kind,
                        reason: reason,
                        text: String(text.prefix(previewLimit)),
                        following: section.blocks.indices.contains(bi + 1)
                            ? String(
                                (section.blocks[bi + 1].items.first?.text ?? "")
                                    .prefix(previewLimit)
                              )
                            : nil
                    ))
                }
            }
        }
        return result
    }

    /// Why we doubt one block, or nil to leave it alone.
    private static func doubt(about block: ContentBlock, at index: Int) -> StructureCandidate.Reason? {
        let joined = block.items.map(\.text).joined(separator: " ")
        switch block.kind {
        case .paragraph:
            // The epigraph shape: short, standalone, opening a section. This is
            // the exact position the King Lear epigraph sits in, and 26 sections
            // in the live store open this way.
            guard index == 0, block.items.count == 1, !joined.isEmpty,
                  joined.count <= epigraphLimit else { return nil }
            return .openingParagraph
        case .box:
            // A labelled box announced itself ("Tip", "Warning") and is not in
            // doubt. An unlabelled one was detected purely by a font band —
            // which is also where footnotes live.
            return block.label == nil ? .unlabelledBox : nil
        case .numberedList, .bulletList:
            // A table of contents is structurally a list. Short items that are
            // mostly page-number-terminated are the tell.
            let short = block.items.filter { $0.text.count <= 80 }.count
            guard block.items.count >= 4, short >= block.items.count * 3 / 4 else { return nil }
            return .listShaped
        case .code, .quote, .caption, .table:
            return nil
        }
    }

    // MARK: The call

    private static func classify(_ batch: [StructureCandidate]) async -> [StructureVerdict]? {
        var request = ClaudeRequest(lane: .classification, prompt: prompt(for: batch))
        request.systemPrompt = """
        You label the structural role of passages extracted from a book PDF. \
        You never rewrite, summarise, or invent text. No preamble.
        """
        request.allowedTools = []
        request.maxTurns = 2
        request.timeout = 90
        request.jsonSchema = schema
        do {
            let reply = try await ClaudeService.shared.run(request)
            return try reply.decodeStructured(StructurePayload.self).verdicts
        } catch {
            // Silent, like SubjectClassifier: the heuristic typing stands and
            // the book is still perfectly readable.
            return nil
        }
    }

    private static let schema: String = {
        let kinds = allowedKinds.map { "\"\($0.rawValue)\"" }.joined(separator: ",")
        return """
        {"type":"object","properties":{"verdicts":{"type":"array","items":\
        {"type":"object","properties":{"id":{"type":"integer"},\
        "kind":{"type":"string","enum":[\(kinds)]},\
        "attribution":{"type":["string","null"]}},\
        "required":["id","kind"],"additionalProperties":false}}},\
        "required":["verdicts"],"additionalProperties":false}
        """
    }()

    private static func prompt(for batch: [StructureCandidate]) -> String {
        var lines: [String] = []
        for (i, candidate) in batch.enumerated() {
            lines.append("""

            ## Passage \(i)
            Heuristic guess: \(candidate.heuristicKind.rawValue) (uncertain: \(candidate.reason.rawValue))
            Text: \(candidate.text)
            Next passage begins: \(candidate.following ?? "(nothing follows)")
            """)
        }
        return """
        These passages were extracted from a book PDF whose font metadata is \
        unreliable — italics and monospace are often lost, so the automatic \
        typing below is a guess. Decide what each passage actually is.

        Choose `kind` from: \(allowedKinds.map(\.rawValue).joined(separator: ", ")).

        Guidance for the cases that are actually hard:
        - An **epigraph** — a short quotation opening a chapter or section, \
        usually with a named source — is a `quote`, not a `paragraph`. Because \
        the extractor loses italics, epigraphs look exactly like body prose.
        - When a quote's citation has been swallowed by the passage that \
        follows it (e.g. the next passage begins "King Lear 1.4 There's an \
        old(ish) joke…"), return that citation in `attribution`, copied \
        **exactly** as it appears — same characters, same spacing, no \
        added or removed punctuation. Do not include any of the sentence that \
        follows it. If the citation is not at the very start of the next \
        passage, omit `attribution`.
        - A **footnote** is body text, so it is a `paragraph`, not a `box`. A \
        `box` is a deliberate callout the author set aside — a tip, a warning, \
        a sidebar.
        - A **table of contents** or a list of chapter titles is a `paragraph`, \
        not a list: it is front matter, not content the reader reads in order.
        - If the heuristic guess already looks right, return it unchanged. \
        Returning the same kind is the expected outcome for most passages.

        Return one verdict per passage, using the passage number as `id`.
        \(lines.joined(separator: "\n"))
        """
    }

    // MARK: Applying verdicts — the safety boundary

    /// Applies verdicts, dropping any that fail validation.
    ///
    /// This is where "never wrong content" is actually enforced, rather than
    /// asked for politely in a prompt:
    ///
    /// - A verdict may only change a block's `kind` and set an attribution.
    ///   Block text is never taken from the model.
    /// - An attribution is only honoured when it is a **verbatim prefix** of
    ///   the following block. If the model paraphrases the citation, or invents
    ///   one, the prefix match fails and nothing moves. This is what makes the
    ///   epigraph un-merge safe: text is only ever *relocated* after we have
    ///   confirmed we are looking at it.
    private static func applied(
        _ verdicts: [StructureVerdict],
        for batch: [StructureCandidate],
        to book: StructuredBook
    ) -> StructuredBook {
        var book = book
        for verdict in verdicts {
            guard batch.indices.contains(verdict.id) else { continue }
            let candidate = batch[verdict.id]
            guard let kind = ContentBlockKind(rawValue: verdict.kind),
                  allowedKinds.contains(kind) else { continue }
            guard book.chapters.indices.contains(candidate.chapter) else { continue }
            var chapter = book.chapters[candidate.chapter]
            guard chapter.sections.indices.contains(candidate.section) else { continue }
            var section = chapter.sections[candidate.section]
            guard section.blocks.indices.contains(candidate.block) else { continue }

            // The block must still be what we asked about — a previous verdict
            // in the same batch could have changed it.
            guard section.blocks[candidate.block].kind == candidate.heuristicKind else { continue }
            section.blocks[candidate.block].kind = kind

            if kind == .quote, let attribution = trimmedAttribution(verdict.attribution) {
                unmerge(attribution, into: &section, at: candidate.block)
            }
            chapter.sections[candidate.section] = section
            book.chapters[candidate.chapter] = chapter
        }
        return book
    }

    private static func trimmedAttribution(_ raw: String?) -> String? {
        guard let value = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              !value.isEmpty, value.count <= 120 else { return nil }
        return value
    }

    /// Moves a citation off the front of the following block and onto the quote
    /// as its `label`, but ONLY if it is really there.
    private static func unmerge(
        _ attribution: String, into section: inout StructuredSection, at index: Int
    ) {
        let next = index + 1
        guard section.blocks.indices.contains(next),
              var text = section.blocks[next].items.first?.text,
              text.hasPrefix(attribution) else { return }

        text.removeFirst(attribution.count)
        let remainder = text.trimmingCharacters(in: .whitespaces)
        section.blocks[index].label = attribution
        if remainder.isEmpty {
            // The following block was nothing but the citation.
            section.blocks.remove(at: next)
        } else {
            section.blocks[next].items[0].text = remainder
        }
    }
}

// MARK: - Running it as a background lane

/// Runs the structure pass *after* import, never inside it.
///
/// The charted plan put this in the import path and handed ticket 28 a named
/// stage. Measurement killed that: on a real 352-page book the pass makes ~10
/// calls at **47–88 seconds each**, so import would have gone from 4 seconds to
/// **~10 minutes** of blocked shelf. No wait screen redeems that, and ticket 27
/// exists precisely to get the reader reading sooner.
///
/// So it joins the lane the app already has for minutes-long work: kicked off
/// beside `WikiGenerator.ensureWiki` and `SubjectClassifier.ensureSubject` when
/// an import finishes, invisible, and free to fail. The book is fully readable
/// throughout with its heuristic typing.
///
/// **This is the first thing in the app that rewrites `BookSection.blocks`
/// after import.** Blocks were write-once, and the guard that keeps that from
/// becoming a hazard is `isSafeToRewrite`: a chapter the reader currently has
/// open is skipped, because re-typing blocks under a reader re-lays out the page
/// beneath them. That is ticket 26's decided policy for the wiki emphasis boost,
/// applied to the same class of problem.
@MainActor
@Observable
final class StructureRefiner {
    static let shared = StructureRefiner()

    private var running: Set<PersistentIdentifier> = []

    /// Re-type a freshly imported book's ambiguous blocks, once, in the
    /// background. Safe to call repeatedly — it no-ops for a book already
    /// refined or already running.
    func ensureStructure(for book: Book) {
        guard ClaudeService.shared.isAvailable else { return }
        guard book.structureRefinedAt == nil else { return }
        let key = book.persistentModelID
        guard !running.contains(key) else { return }
        running.insert(key)

        Task { @MainActor [weak self] in
            defer { self?.running.remove(key) }
            let snapshot = StructuredBook(
                title: book.title,
                author: book.author,
                chapters: book.chapters
                    .sorted { $0.index < $1.index }
                    .map { chapter in
                        StructuredChapter(
                            title: chapter.title,
                            sections: chapter.sections
                                .sorted { $0.index < $1.index }
                                .map { StructuredSection(title: $0.title, blocks: $0.blocks) }
                        )
                    },
                diagnostics: []
            )
            let refined = await StructurePass.refined(snapshot)
            Self.write(refined, into: book)
            book.structureRefinedAt = .now
        }
    }

    /// Writes re-typed blocks back, chapter by chapter, skipping any chapter
    /// that would change under the reader.
    private static func write(_ refined: StructuredBook, into book: Book) {
        let chapters = book.chapters.sorted { $0.index < $1.index }
        let openChapter = book.readingPosition?.chapterIndex
        for (ci, chapter) in chapters.enumerated() {
            guard refined.chapters.indices.contains(ci) else { continue }
            // The one hard rule: never re-lay-out the page someone is reading.
            guard ci != openChapter else { continue }
            let sections = chapter.sections.sorted { $0.index < $1.index }
            for (si, section) in sections.enumerated() {
                guard refined.chapters[ci].sections.indices.contains(si) else { continue }
                let updated = refined.chapters[ci].sections[si].blocks
                // Cheap guard against writing a no-op (and against a snapshot
                // that drifted): only touch sections that actually changed.
                guard updated != section.blocks else { continue }
                section.blocks = updated
            }
        }
    }
}
