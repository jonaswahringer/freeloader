import Foundation

// Per-book term weighting (ticket 26, second revision).
//
// WHY THIS EXISTS. Ticket 25 sized emphasis from word *rarity*, on the
// reasoning that a rare word is a surprising word. Measured against two real
// books that turned out to be the wrong signal twice over:
//
//   • With the compact 6k frequency table, "rare" collapsed into "absent from
//     the table". 100% of highlighted words were out-of-vocabulary, so the
//     bold ink marked our lexical gaps rather than the book's ideas.
//   • Even with a perfect table it would still be wrong, because meaningful
//     and rare are different properties. In "In some ways programming is like
//     painting", `programming` (Zipf 4.69) and `ways` (Zipf 4.75) are equally
//     rare to within 0.01 — no frequency rule, absolute or relative, can
//     separate the word carrying the sentence from the word padding it.
//
// What does separate them is how hard THIS BOOK leans on the word. Keyness is
// the ratio between the rate a word occurs here and the rate general English
// predicts, which needs no external resource — the book is its own corpus.
// Measured over 328k tokens it reads the subject of a book straight off:
//
//   The Pragmatic Programmer → pragmatic, duplication, orthogonality,
//                              refactoring, metadata, tracer, prototype
//   Hands-On ML              → dataset, tensorflow, neural, regression,
//                              gradient, batch, keras, convolutional
//
// BOOK-LEVEL, NOT CHAPTER-LEVEL. Per-chapter rates were the cheaper design
// (no plumbing, no ordering) and are unusable: across 64 real chapters the
// median is 5,333 words but the 10th percentile is 60, and a 60-word chapter
// makes every word it repeats look like a term of art.
//
// THREADING. Built on demand from `ChapterBuilder`'s detached build pass, so
// this follows `WordFeatureStore`'s pattern rather than being an actor: a
// lock-guarded final class, no executor hop per lookup. Building one book's
// table costs ~400ms (tokenising ~175k words), which is why `register` only
// stores the text and the table is built lazily off the main thread.
struct TermWeights: Sendable {
    /// The weighting for a book we have no text for — every word scores 0, so
    /// emphasis falls back to rarity alone.
    static let none = TermWeights(scores: [:])

    private let scores: [String: Double]

    init(scores: [String: Double]) { self.scores = scores }

    /// How much this book is *about* `word`, 0 … 1, for an already-normalized
    /// lowercase form. 0 for anything the book barely uses.
    func keyness(of word: String) -> Double { scores[word] ?? 0 }

    var isEmpty: Bool { scores.isEmpty }
}

final class BookTermWeights: @unchecked Sendable {
    static let shared = BookTermWeights()

    private let lock = NSLock()
    /// Raw paragraph text per book, awaiting its first (expensive) tokenization.
    private var corpora: [String: [String]] = [:]
    private var built: [String: TermWeights] = [:]
    private var order: [String] = []
    /// A reader has one book open; two neighbours covers a mid-session switch.
    private let capacity = 3

    /// True once `register` has been given this book's text — lets the caller
    /// skip collecting it a second time.
    func isRegistered(_ bookID: String) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return corpora[bookID] != nil || built[bookID] != nil
    }

    /// Hands this book's body text over WITHOUT tokenizing it. Cheap enough for
    /// the main thread; the autoclosure means an already-registered book never
    /// pays even the collection cost.
    func register(bookID: String, paragraphs: @autoclosure () -> [String]) {
        lock.lock()
        let known = corpora[bookID] != nil || built[bookID] != nil
        lock.unlock()
        guard !known else { return }
        let text = paragraphs()
        lock.lock()
        corpora[bookID] = text
        lock.unlock()
    }

    /// The book's term weighting, building it on first use.
    ///
    /// MUST NOT be called on the main thread for an unbuilt book — the build is
    /// a full pass over the book's text. `ChapterBuilder.build` is the only
    /// caller and already runs detached.
    func weights(for bookID: String) -> TermWeights {
        lock.lock()
        if let hit = built[bookID] {
            touch(bookID)
            lock.unlock()
            return hit
        }
        guard let corpus = corpora[bookID] else {
            lock.unlock()
            return .none
        }
        lock.unlock()

        // Built outside the lock: 400ms of tokenizing must not block every
        // other chapter's word lookups. A concurrent duplicate build is
        // possible and harmless — both produce the same table.
        let table = Self.build(from: corpus)

        lock.lock()
        built[bookID] = table
        corpora[bookID] = nil
        touch(bookID)
        while order.count > capacity, let oldest = order.first {
            order.removeFirst()
            built[oldest] = nil
            corpora[oldest] = nil
        }
        lock.unlock()
        return table
    }

    /// Caller holds the lock.
    private func touch(_ bookID: String) {
        if let i = order.firstIndex(of: bookID) { order.remove(at: i) }
        order.append(bookID)
    }

    // MARK: - The measurement

    static func build(from paragraphs: [String]) -> TermWeights {
        var counts: [String: Int] = [:]
        var total = 0
        for paragraph in paragraphs {
            for raw in paragraph.split(separator: " ", omittingEmptySubsequences: true) {
                let word = WordFeatureStore.normalize(String(raw))
                guard !word.isEmpty else { continue }
                counts[word, default: 0] += 1
                total += 1
            }
        }
        guard total > 0 else { return .none }

        var scores: [String: Double] = [:]
        scores.reserveCapacity(counts.count / 2)
        for (word, count) in counts where count >= EmphasisTunables.minimumOccurrences {
            // Only the Zipf is wanted here, never `WordFeatureStore.features` —
            // its syllable pass calls the hyphenation API per word type and
            // dominates the build.
            let zipf = WordFrequencyTable.lookup(word).zipf
            let observed = Double(count) / Double(total) * 1_000_000
            // Zipf is log10(occurrences per billion), so per million is 10^(z-3).
            // Out-of-table words are floored well above `defaultZipf`: we do not
            // know they are rare, only that we could not look them up, and
            // pricing them as rare is what made every table gap shout.
            let expected = pow(
                10.0,
                Double(max(zipf, EmphasisTunables.outOfTableExpectedZipf)) - 3.0
            )
            let keyness = log10(observed / expected)
            guard keyness > 0 else { continue }
            scores[word] = min(keyness / EmphasisTunables.keynessSpan, 1)
        }
        return TermWeights(scores: scores)
    }
}
