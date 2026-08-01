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
        /// Ticket 37: the opening paragraph of a section that has **no title**.
        /// Either the section genuinely has no heading (the normal case — a
        /// chapter's opening blurb), or the heading was set in a font the
        /// extractor failed to separate and is now glued to the front of the
        /// prose. The two are indistinguishable from the text alone, which is
        /// exactly the shape this pass exists to resolve.
        case untitledOpening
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
    /// Ticket 37: a section heading glued to the front of THIS block
    /// ("You Can't Write Perfect Software Did that hurt?…"). Same discipline
    /// as `attribution`, pointed at the same block instead of the next one —
    /// only applied when it is a verbatim prefix of the text we sent.
    let heading: String?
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

    /// Re-type the ambiguous blocks of one chapter.
    ///
    /// **A chapter is the unit of work, not the book.** The first cut refined
    /// the whole book and returned it in one value, which meant ~11 calls at
    /// 47–88 seconds each — around ten minutes — during which nothing was
    /// written. Quitting the app inside that window (which is most of it) threw
    /// away every completed call: measured on the real re-import, five chapters
    /// classified, ~$0.25 of quota spent, zero blocks changed and no stamp. The
    /// caller writes each chapter back as it lands, so the work that has been
    /// paid for is the work that survives.
    ///
    /// What one chapter's pass produced.
    ///
    /// `complete` is separate from `chapter` on purpose. A chapter nobody asked
    /// about and a chapter whose call failed both yield no blocks to write, and
    /// collapsing them into one "nothing happened" is how a dropped chapter
    /// gets stamped as finished and never retried — the exact mistake the
    /// reading-position guard made. Failure here is loud enough for the caller
    /// to withhold the stamp; every path still leaves a readable chapter.
    struct ChapterOutcome {
        /// Re-typed blocks, or nil if nothing changed.
        let chapter: StructuredChapter?
        /// False if any call for this chapter failed: Claude unavailable,
        /// rate-limited, malformed output, a verdict that fails validation.
        let complete: Bool
    }

    static func refined(chapter: StructuredChapter) async -> ChapterOutcome {
        guard ClaudeService.shared.isAvailable else {
            return ChapterOutcome(chapter: nil, complete: false)
        }
        let candidates = self.candidates(in: chapter)
        guard !candidates.isEmpty else {
            // Nothing in doubt — genuinely done, not skipped.
            return ChapterOutcome(chapter: nil, complete: true)
        }

        var result = chapter
        var judged = false
        var complete = true
        // Normally one call per chapter; split only if a chapter is unusually
        // dense, which keeps each prompt short enough to be answered carefully.
        for start in stride(from: 0, to: candidates.count, by: batchLimit) {
            let batch = Array(candidates[start..<min(start + batchLimit, candidates.count)])
            guard let verdicts = await classify(batch) else { complete = false; continue }
            let before = result
            result = applied(verdicts, for: batch, to: result)
            // What the call actually accomplished. Ticket 32's stated bar was a
            // measurement that would catch the pass being silently useless;
            // this is that measurement at runtime rather than in a one-off
            // harness, and it is the line that would have shown, on the first
            // real run, that every call was billed and none re-typed anything.
            // `disagreed` vs `re-typed` is the split that matters: a model that
            // returned the heuristic kind for everything and a validation layer
            // that threw every verdict away both show up as zero changes.
            let disagreed = verdicts.filter { verdict in
                batch.indices.contains(verdict.id)
                    && verdict.kind != batch[verdict.id].heuristicKind.rawValue
            }.count
            await ClaudeMetrics.shared.record(
                lane: .classification, reply: nil,
                note: "structure: asked \(batch.count), \(verdicts.count) verdicts, "
                    + "\(disagreed) disagreed, \(retypedCount(from: before, to: result)) re-typed"
            )
            judged = true
        }
        // A partly-answered chapter still writes what it learned; it just
        // doesn't count as finished.
        return ChapterOutcome(chapter: judged ? result : nil, complete: complete)
    }

    /// How many blocks a batch actually re-typed — the difference between a
    /// model that agreed with every heuristic and one whose answer never
    /// arrived is invisible in the reply itself.
    private static func retypedCount(
        from before: StructuredChapter, to after: StructuredChapter
    ) -> Int {
        var count = 0
        for (si, section) in after.sections.enumerated() {
            guard before.sections.indices.contains(si) else { continue }
            let old = before.sections[si].blocks
            for (bi, block) in section.blocks.enumerated() {
                guard old.indices.contains(bi) else { continue }
                if old[bi].kind != block.kind || old[bi].label != block.label { count += 1 }
            }
        }
        return count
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
        var batches = 0
        for chapter in book.chapters {
            let candidates = self.candidates(in: chapter)
            for candidate in candidates {
                counts[candidate.reason.rawValue, default: 0] += 1
            }
            // A chapter is a call (or more, if it is dense) — see `refined`.
            batches += Int((Double(candidates.count) / Double(batchLimit)).rounded(.up))
        }
        counts["batches"] = batches
        return counts
    }

    /// The ambiguous middle of one chapter. Everything not selected here keeps
    /// its heuristic verdict and costs nothing.
    private static func candidates(in chapter: StructuredChapter) -> [StructureCandidate] {
        var result: [StructureCandidate] = []
        for (si, section) in chapter.sections.enumerated() {
            for (bi, block) in section.blocks.enumerated() {
                let untitled = (section.title ?? "").trimmingCharacters(
                    in: .whitespacesAndNewlines
                ).isEmpty
                guard let reason = doubt(about: block, at: bi, inUntitledSection: untitled)
                else { continue }
                let text = block.items.map(\.text).joined(separator: " ")
                result.append(StructureCandidate(
                    section: si, block: bi,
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
        return result
    }

    /// Why we doubt one block, or nil to leave it alone.
    private static func doubt(
        about block: ContentBlock, at index: Int, inUntitledSection untitled: Bool
    ) -> StructureCandidate.Reason? {
        let joined = block.items.map(\.text).joined(separator: " ")
        switch block.kind {
        case .paragraph:
            guard index == 0, !joined.isEmpty else { return nil }
            // The epigraph shape: short, standalone, opening a section. This is
            // the exact position the King Lear epigraph sits in, and 26 sections
            // in the live store open this way.
            if block.items.count == 1, joined.count <= epigraphLimit {
                return .openingParagraph
            }
            // Ticket 37: a long opening paragraph is not an epigraph, but if its
            // section has NO title it is one of exactly two things — a chapter's
            // opening blurb (which correctly has no heading) or a heading the
            // extractor glued to the prose. Measured on the real book this adds
            // 9 candidates to a pass that already sends ~165, and 8 of those 9
            // are the innocent case; the point is that the ninth is unreachable
            // any other way, because nothing in the text distinguishes them.
            if untitled { return .untitledOpening }
            return nil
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
        case .code, .quote, .caption, .table, .footnote:
            // A note band names itself: it is set apart on the page and opens on
            // its own number. Nothing an LLM can add to that.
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
        // 6, matching `SubjectClassifier` on this same lane. It was 2, on the
        // reasoning that a no-tools call needs one turn — but `--json-schema`
        // spends a turn of its own, so a schema'd call needs headroom, which is
        // why every other lane that passes a schema sets 6–12 and why
        // `ClaudeService`'s own header says >= 8. At 2 this threw
        // `maxTurnsExceeded` and dropped a whole chapter, silently.
        request.maxTurns = 6
        request.timeout = 90
        request.jsonSchema = schema
        do {
            let reply = try await ClaudeService.shared.run(request)
            return try reply.decodeStructured(StructurePayload.self).verdicts
        } catch {
            // Degrades like SubjectClassifier — the heuristic typing stands and
            // the book is still perfectly readable — but it does NOT degrade
            // quietly. `ClaudeService` records the call itself, so a *billed*
            // call whose payload then failed to decode left no trace anywhere:
            // cost in the log, no verdicts, no changes, no error. That is the
            // same shape of invisibility ticket 20 shipped and ticket 32 was
            // written to catch, so it gets a line of its own.
            await ClaudeMetrics.shared.record(
                lane: .classification, reply: nil, error: "structure: \(error)"
            )
            return nil
        }
    }

    private static let schema: String = {
        let kinds = allowedKinds.map { "\"\($0.rawValue)\"" }.joined(separator: ",")
        return """
        {"type":"object","properties":{"verdicts":{"type":"array","items":\
        {"type":"object","properties":{"id":{"type":"integer"},\
        "kind":{"type":"string","enum":[\(kinds)]},\
        "attribution":{"type":["string","null"]},\
        "heading":{"type":["string","null"]}},\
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
        - A passage marked `untitled_opening` opens a section that has no \
        heading of its own. Usually that is correct — a chapter's opening \
        paragraphs run straight on from the chapter title. But sometimes the \
        extractor failed to separate a heading and it is now stuck to the front \
        of the prose, like "You Can't Write Perfect Software Did that hurt? It \
        shouldn't." — where *You Can't Write Perfect Software* is the section \
        heading and *Did that hurt?* starts the body. When and only when you \
        see that, return the heading in `heading`, copied **exactly** as it \
        appears at the very start of the passage — same characters, same \
        spacing, nothing added or removed, and none of the sentence that \
        follows it. A passage that simply begins with a capitalised name, or \
        that cites another section ("In Dead Programs Tell No Lies, page 120, \
        we suggested…"), is ordinary prose: omit `heading`. When in doubt, omit \
        it — a missed heading costs one plain-looking page, a wrong one \
        deletes a sentence from the book.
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
        to chapter: StructuredChapter
    ) -> StructuredChapter {
        var chapter = chapter
        for verdict in verdicts {
            guard batch.indices.contains(verdict.id) else { continue }
            let candidate = batch[verdict.id]
            guard let kind = ContentBlockKind(rawValue: verdict.kind),
                  allowedKinds.contains(kind) else { continue }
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
            if let heading = trimmedAttribution(verdict.heading) {
                promote(heading, into: &section, at: candidate.block)
            }
            chapter.sections[candidate.section] = section
        }
        return chapter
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

    /// Ticket 37: moves a heading off the front of its own block and onto the
    /// section as its title — but ONLY if it is really there.
    ///
    /// Same shape as `unmerge`, and the same reason: the model returns a
    /// *claim* about text, and we only act on it after finding that exact text
    /// where it said it would be. A paraphrased or invented heading fails the
    /// prefix test and nothing moves. That matters more here than for a
    /// citation, because this path *removes* characters from the body — a
    /// hallucinated heading that we trusted would delete a sentence from the
    /// book.
    ///
    /// Three further conditions, each closing a way this could go wrong:
    ///
    /// - The section must still have **no title**. Never overwrite a heading
    ///   the extractor got right.
    /// - The heading must not be the **whole** block. A section whose body we
    ///   promoted entirely into its own title would lose that prose from the
    ///   reading column, the search index and the wiki alike.
    /// - The remainder must still start a sentence with a capital, which is
    ///   what the split claims: `…Software` | `Did that hurt?`. If the cut
    ///   lands mid-sentence the model has mis-drawn the boundary.
    private static func promote(
        _ heading: String, into section: inout StructuredSection, at index: Int
    ) {
        guard (section.title ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              section.blocks.indices.contains(index),
              var text = section.blocks[index].items.first?.text,
              text.hasPrefix(heading) else { return }

        text.removeFirst(heading.count)
        let remainder = text.trimmingCharacters(in: .whitespaces)
        guard let first = remainder.first, first.isUppercase || first.isNumber else { return }

        section.title = heading
        section.blocks[index].items[0].text = remainder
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
/// becoming a hazard is that a chapter the reader is *looking at* is not
/// written under them — re-typing blocks beneath a reader re-lays out the page.
/// That is ticket 26's decided policy for the wiki emphasis boost, applied to
/// the same class of problem.
///
/// The first cut read that guard off `Book.readingPosition`, and **that made
/// the whole feature a no-op on the chapter that motivated it.** A
/// `ReadingPosition` is created by `PDFImporter` at import time, pointing at
/// the first content chapter — so "the chapter the reader has open" evaluated
/// to "chapter 1 of every book, from the second it existed, whether or not
/// anyone had ever opened it". Chapter 1 of *The Pragmatic Programmer* is where
/// the King Lear epigraph in ticket 32's acceptance case lives. It was skipped
/// on every import, and `structureRefinedAt` was stamped anyway, so it was
/// never retried. A saved position is a bookmark; it is not a reader. So the
/// signal now comes live from `ReadingView` (`readerOpened`/`readerClosed`) and
/// means only what it says.
@MainActor
@Observable
final class StructureRefiner {
    static let shared = StructureRefiner()

    private var running: Set<PersistentIdentifier> = []

    /// The chapter a reader has genuinely on screen right now, published by
    /// `ReadingView`. Nil when no reading view is open — which is most of the
    /// time, and is exactly when this pass is free to write.
    private var onScreen: (book: PersistentIdentifier, chapter: Int)?

    /// A chapter that came back refined while its reader was looking at it.
    /// Held rather than dropped: the calls are already paid for, and the reader
    /// turning the page is all it takes to make the write safe.
    private struct Deferral {
        let book: Book
        let chapter: Chapter
        let index: Int
        let refined: StructuredChapter
    }
    private var deferrals: [Deferral] = []
    /// Books whose run has finished but which still have deferred chapters —
    /// they get their completion stamp once those land, and not before.
    private var awaitingStamp: [PersistentIdentifier: Book] = [:]

    // MARK: The live reader signal

    /// Called by `ReadingView` when it appears and whenever the chapter
    /// changes. Turning a page is also the moment a held write becomes safe,
    /// so this flushes.
    func readerOpened(book: Book?, chapter: Int) {
        onScreen = book.map { ($0.persistentModelID, chapter) }
        flushDeferrals()
    }

    /// Called by `ReadingView` on dismissal — the whole book is now writable.
    func readerClosed() {
        onScreen = nil
        flushDeferrals()
    }

    private func isOnScreen(_ book: Book, _ index: Int) -> Bool {
        onScreen?.book == book.persistentModelID && onScreen?.chapter == index
    }

    // MARK: Running the pass

    /// Retroactive pass at launch, mirroring `WikiGenerator.scan`: a book whose
    /// run was cut short by a quit has no stamp, and without this nothing ever
    /// picked it up again — only a fresh re-import did, which then hit the
    /// reading-position bug above. A ~10-minute background job needs a way back
    /// in, because the app will be quit inside that window routinely.
    func scan(books: [Book]) {
        for book in books { ensureStructure(for: book) }
    }

    /// Re-type a book's ambiguous blocks, once, in the background. Safe to call
    /// repeatedly — it no-ops for a book already refined or already running.
    func ensureStructure(for book: Book) {
        guard ClaudeService.shared.isAvailable else { return }
        guard book.structureRefinedAt == nil else { return }
        let key = book.persistentModelID
        guard !running.contains(key) else { return }
        running.insert(key)

        Task { @MainActor [weak self] in
            defer { self?.running.remove(key) }
            let chapters = book.chapters.sorted { $0.index < $1.index }
            var complete = true
            for (ci, chapter) in chapters.enumerated() {
                // The book may have been deleted from the shelf mid-run; a
                // detached model has nothing to write into.
                guard book.modelContext != nil else { return }
                let snapshot = StructuredChapter(
                    title: chapter.title,
                    sections: chapter.sections
                        .sorted { $0.index < $1.index }
                        .map { StructuredSection(title: $0.title, blocks: $0.blocks) }
                )
                let outcome = await StructurePass.refined(chapter: snapshot)
                if !outcome.complete { complete = false }
                guard let refined = outcome.chapter, book.modelContext != nil else { continue }
                guard let self else { return }
                // Written here, one chapter at a time, rather than banked until
                // the whole book is done — see `StructurePass.refined`.
                if self.isOnScreen(book, ci) {
                    self.deferrals.append(
                        Deferral(book: book, chapter: chapter, index: ci, refined: refined)
                    )
                } else {
                    Self.write(refined, into: chapter)
                }
            }
            self?.settle(book, complete: complete)
        }
    }

    /// Writes any held chapter whose reader has moved on.
    private func flushDeferrals() {
        guard !deferrals.isEmpty else { return }
        var held: [Deferral] = []
        for deferral in deferrals {
            guard deferral.book.modelContext != nil else { continue }
            if isOnScreen(deferral.book, deferral.index) {
                held.append(deferral)
            } else {
                Self.write(deferral.refined, into: deferral.chapter)
            }
        }
        deferrals = held
        // Anything in `awaitingStamp` got there from a complete run.
        for book in awaitingStamp.values { settle(book, complete: true) }
    }

    /// Stamps a book done once every chapter of it has actually been written.
    ///
    /// Withheld in two cases, because the stamp is what stops `scan` from ever
    /// looking at this book again: while a write is still held (a book missing
    /// the one chapter its reader was sitting in is not done), and after any
    /// failed call (a chapter that was dropped is unjudged, not clean). Both
    /// leave the book to the next launch's sweep, which costs a re-run — the
    /// price of never silently declaring an unfinished book finished.
    private func settle(_ book: Book, complete: Bool) {
        let key = book.persistentModelID
        guard complete, book.modelContext != nil else { awaitingStamp[key] = nil; return }
        if deferrals.contains(where: { $0.book.persistentModelID == key }) {
            awaitingStamp[key] = book
        } else {
            book.structureRefinedAt = .now
            awaitingStamp[key] = nil
        }
    }

    /// Writes one chapter's re-typed blocks back, section by section.
    private static func write(_ refined: StructuredChapter, into chapter: Chapter) {
        let sections = chapter.sections.sorted { $0.index < $1.index }
        for (si, section) in sections.enumerated() {
            guard refined.sections.indices.contains(si) else { continue }
            let updated = refined.sections[si].blocks
            // Ticket 37: a promoted heading changes the TITLE as well as the
            // blocks, and only ever from empty to something — `promote` refuses
            // to overwrite a title the extractor got right, so this can't
            // clobber one that drifted in since the snapshot.
            let refinedTitle = refined.sections[si].title
            let titleIsNew = !(refinedTitle ?? "").isEmpty
                && (section.title ?? "").trimmingCharacters(
                    in: .whitespacesAndNewlines
                ).isEmpty
            // Cheap guard against writing a no-op (and against a snapshot that
            // drifted): only touch sections that actually changed.
            guard updated != section.blocks || titleIsNew else { continue }
            if titleIsNew { section.title = refinedTitle }
            section.blocks = updated
        }
    }
}
