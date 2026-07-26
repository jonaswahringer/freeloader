import Foundation

// Shared per-word feature store (ticket 18; designed with ticket 15).
//
// A word's *intrinsic* difficulty/importance signal — how costly it is for a
// skilled reader to process — is a property of the word TYPE, not of where it
// occurs, so it is computed once per unique lowercase form and cached
// process-wide. Two surfaces consume the same signal:
//
//   • ticket 15 (smarter bionic emphasis) — sizes the bold prefix from
//     zipfFrequency + isFunctionWord, snaps it on syllableCount.
//   • ticket 18 (this pacing engine) — weights dwell time from the same
//     features plus its own structural classes.
//
// Everything here is a pure lookup over a bundled frequency table + an
// embedded closed-class list + the system hyphenation API. No network, no
// LLM, no SwiftData — safe to call from ChapterBuilder's off-main build pass.

/// Word-intrinsic features, cached by lowercase form (see `WordFeatureStore`).
struct WordFeatures: Sendable, Equatable {
    /// Zipf frequency 1–7 (low = rare/hard, high = common/easy). Out-of-table
    /// words default to `WordFrequencyTable.defaultZipf` (treated as rare).
    let zipfFrequency: Float
    /// Closed-class membership (articles, prepositions, pronouns, conjunctions,
    /// common auxiliaries/modals).
    let isFunctionWord: Bool
    /// Syllable count from the system hyphenation API (+1 per break), with a
    /// vowel-group heuristic fallback where hyphenation data is unavailable.
    let syllableCount: Int
    /// Significant-letter count (letters + digits), the length signal both
    /// surfaces already used.
    let length: Int
    /// Positions (in significant-letter counts from the word's start) where the
    /// system hyphenation API permits a break — ticket 25's emphasis snapping
    /// needs the break *locations*, not just how many there are. Empty when the
    /// locale has no hyphenation data, which degrades snapping to a no-op.
    let syllableBreaks: [Int]
    /// How `zipfFrequency` was arrived at (ticket 25). Surfaces read this to
    /// distinguish "rare word" from "word we simply could not look up".
    let resolution: WordFrequencyTable.Resolution

    /// Neutral features for an empty/punctuation-only token.
    static let neutral = WordFeatures(
        zipfFrequency: WordFrequencyTable.defaultZipf,
        isFunctionWord: false, syllableCount: 1, length: 0,
        syllableBreaks: [], resolution: .unknown
    )

    /// How much this word is worth looking at: 0 (effortless glue) … 1 (costly,
    /// information-dense). Word frequency *is* self-information — a rare word is
    /// a surprising word — so the same curve drives both surfaces that care how
    /// hard a word is: ticket 25's bold length and ticket 18's dwell time. Each
    /// passes its own `floor` because each has its own taste to tune; the shape
    /// stays shared so the two can never drift apart.
    func importance(floor: Double) -> Double {
        if isFunctionWord { return floor }
        let raw = (7.0 - Double(zipfFrequency)) / 6.0
        return min(max(raw, floor), 1.0)
    }
}

// MARK: - Closed-class function words (embedded, English)

enum FunctionWords {
    /// Articles, prepositions, pronouns, conjunctions, common auxiliaries and
    /// modals — the words the eye-movement literature skips disproportionately
    /// because they are short and extremely high-frequency (ticket 15 §2A).
    static let set: Set<String> = [
        // articles / determiners
        "a", "an", "the", "this", "that", "these", "those", "some", "any",
        "no", "every", "each", "either", "neither", "such", "all", "both",
        "another", "other",
        // pronouns
        "i", "me", "my", "mine", "myself", "we", "us", "our", "ours",
        "ourselves", "you", "your", "yours", "yourself", "yourselves",
        "he", "him", "his", "himself", "she", "her", "hers", "herself",
        "it", "its", "itself", "they", "them", "their", "theirs",
        "themselves", "who", "whom", "whose", "which", "what", "whatever",
        "whoever", "whomever", "one", "ones", "oneself",
        // prepositions
        "of", "in", "on", "at", "to", "from", "by", "for", "with", "about",
        "against", "between", "into", "through", "during", "before", "after",
        "above", "below", "up", "down", "out", "off", "over", "under",
        "again", "further", "then", "once", "onto", "upon", "within",
        "without", "toward", "towards", "among", "amongst", "across",
        "behind", "beyond", "beside", "besides", "near", "per", "via",
        "amid", "unto", "throughout", "underneath", "atop",
        // conjunctions
        "and", "but", "or", "nor", "so", "yet", "as", "if", "than", "because",
        "while", "where", "when", "whether", "though", "although", "since",
        "unless", "until", "till", "whereas", "whenever", "wherever",
        // auxiliaries / modals / copula
        "be", "am", "is", "are", "was", "were", "been", "being", "do", "does",
        "did", "have", "has", "had", "having", "will", "would", "shall",
        "should", "can", "could", "may", "might", "must", "ought",
        // common high-frequency adverbial / negation glue
        "not", "no", "nor", "too", "very", "just", "only", "also", "even",
        "there", "here", "how", "why",
    ]

    static func contains(_ lowercased: String) -> Bool { set.contains(lowercased) }
}

// MARK: - Semantically light content words (ticket 26, second revision)

/// Words that are open-class by grammar but carry no topic — the ones a reader
/// skims past even though `FunctionWords` does not cover them.
///
/// This list exists because of one sentence. In "In some ways programming is
/// like painting", `ways` (Zipf 4.75) and `programming` (Zipf 4.69) are equally
/// rare, and `ways` is a noun, so neither the frequency table nor a
/// part-of-speech tagger can tell them apart. The only thing that separates
/// them is that "in some ways" is a hedge and "programming" is the subject.
/// That is lexical knowledge, so it is written down as lexical knowledge.
///
/// Kept deliberately blunt: delexical nouns, light verbs, page furniture and
/// evaluative modifiers. Anything genuinely load-bearing in some book (`type`
/// in a language book, `model` in a statistics one) is left out — keyness
/// already promotes those where they matter, and vetoing them here would be
/// unrecoverable.
enum LightWords {
    static let set: Set<String> = [
        // delexical / shell nouns
        "way", "ways", "thing", "things", "kind", "kinds", "sort", "sorts",
        "case", "cases", "fact", "facts", "part", "parts", "point", "points",
        "number", "numbers", "amount", "lot", "lots", "bit", "bits", "piece",
        "pieces", "place", "places", "area", "areas", "side", "sides", "end",
        "ends", "time", "times", "day", "days", "year", "years", "moment",
        "people", "person", "one", "ones", "something", "anything",
        "everything", "nothing", "someone", "anyone", "everyone", "reason",
        "reasons", "order", "level", "form",
        // light verbs
        "be", "been", "being", "am", "is", "are", "was", "were", "have", "has",
        "had", "having", "do", "does", "did", "done", "doing", "get", "gets",
        "got", "getting", "make", "makes", "made", "making", "take", "takes",
        "took", "taken", "taking", "give", "gives", "gave", "given", "go",
        "goes", "went", "gone", "going", "come", "comes", "came", "coming",
        "put", "puts", "use", "uses", "used", "using", "say", "says", "said",
        "see", "sees", "saw", "seen", "look", "looks", "looked", "find",
        "finds", "found", "want", "wants", "wanted", "need", "needs", "needed",
        "know", "knows", "knew", "known", "think", "thinks", "thought", "seem",
        "seems", "seemed", "become", "becomes", "became", "keep", "keeps",
        "kept", "let", "lets", "try", "tries", "tried", "trying", "call",
        "calls", "called", "mean", "means", "tell", "tells", "told", "turn",
        "turns", "start", "starts", "started", "show", "shows",
        // page furniture — a cross-reference is not a thought
        "figure", "figures", "chapter", "chapters", "section", "sections",
        "table", "tables", "page", "pages", "note", "notes", "e.g", "i.e",
        "etc", "example", "examples",
        // evaluative / quantifying modifiers
        "different", "same", "other", "others", "similar", "various",
        "certain", "particular", "general", "common", "important", "possible",
        "available", "useful", "better", "best", "good", "great", "little",
        "main", "single", "simple", "easy", "hard", "new", "old",
        // adverbs the "-ly" test below cannot reach
        "often", "perhaps", "instead", "however", "therefore", "thus", "hence",
        "moreover", "furthermore", "indeed", "also", "still", "already",
        "always", "never", "sometimes", "usually", "rather", "quite", "very",
        "just", "only", "even", "again", "once", "now", "then", "here",
        "there", "well", "maybe", "almost", "enough", "together", "otherwise",
        "meanwhile", "nevertheless", "first", "second", "next", "later",
        "soon", "ever", "far", "near", "much", "many", "most", "less",
        "least", "more", "yet", "though",
    ]

    static func contains(_ lowercased: String) -> Bool { set.contains(lowercased) }

    /// An "-ly" adverb, identified without a part-of-speech tagger: drop the
    /// suffix and see whether a real word is left.
    ///
    /// The stem-length guard is what keeps the net off nouns and verbs that
    /// merely end in "ly" — "apply"/"reply" (stems "app"/"rep") and
    /// "family"/"anomaly"/"july" all fail it. The two rewrites catch the
    /// productive spellings: "automatically" → "automatic" (via -al) and
    /// "easily" → "easy" (via -i → -y).
    ///
    /// Measured on 328k tokens this removed `automatically`, `often`, `partly`
    /// and `finally` from the highlighted set without taking any topic word
    /// with them — an adverb modifies the claim, it is never the claim.
    static func isAdverbForm(_ lowercased: String) -> Bool {
        guard lowercased.hasSuffix("ly") else { return false }
        let stem = String(lowercased.dropLast(2))
        guard stem.count >= 4 else { return false }
        var candidates = [stem, stem + "e"]
        if stem.hasSuffix("al") { candidates.append(String(stem.dropLast(2))) }
        if stem.hasSuffix("i") { candidates.append(stem.dropLast() + "y") }
        return candidates.contains { WordFrequencyTable.zipf(for: $0) != nil }
    }
}

// MARK: - Syllable counting (system hyphenation, heuristic fallback)

enum Syllables {
    /// Positions inside the letters-only form of `word` at which the system
    /// hyphenation API permits a break, ascending. A position of `n` means "a
    /// break may fall after the nth letter".
    ///
    /// Ticket 15 asked only for a syllable *count*; ticket 25's boundary
    /// snapping needs the locations, and the count falls out of them for free
    /// (breaks + 1), so one backwards walk now serves both. Returns empty where
    /// the locale carries no hyphenation data — callers degrade, never break.
    static func breaks(of word: String, locale: CFLocale) -> [Int] {
        let letters = word.lowercased().filter { $0.isLetter }
        guard letters.count > 1 else { return [] }

        let cf = letters as CFString
        let length = CFStringGetLength(cf)
        guard length > 1 else { return [] }

        var positions: [Int] = []
        var index = length
        // Walk backwards asking for the break allowed before `index`.
        while index > 1 {
            let loc = CFStringGetHyphenationLocationBeforeIndex(
                cf, index, CFRange(location: 0, length: length), 0, locale, nil
            )
            guard loc != kCFNotFound, loc > 0, loc < index else { break }
            positions.append(loc)
            index = loc
        }
        return positions.reversed()
    }

    /// Approximate syllable count = hyphenation break count + 1, with a
    /// vowel-group heuristic fallback where the locale has no hyphenation data.
    static func count(of word: String, breaks: [Int]) -> Int {
        if !breaks.isEmpty { return breaks.count + 1 }
        let letters = word.lowercased().filter { $0.isLetter }
        guard letters.count > 1 else { return 1 }
        return vowelGroupCount(of: letters)
    }

    /// Fallback: count runs of vowels, drop a silent trailing "e".
    private static func vowelGroupCount(of letters: String) -> Int {
        let vowels = Set("aeiouy")
        var groups = 0
        var inVowel = false
        for ch in letters {
            let isVowel = vowels.contains(ch)
            if isVowel, !inVowel { groups += 1 }
            inVowel = isVowel
        }
        if letters.count > 2, letters.hasSuffix("e"), groups > 1 { groups -= 1 }
        return max(groups, 1)
    }
}

// MARK: - Process-wide feature cache

/// Thread-safe cache of `WordFeatures` keyed by lowercase form. Called from
/// ChapterBuilder / ChapterLayoutEngine's detached (background) build passes,
/// so it guards a plain dictionary with a lock rather than being an actor —
/// the layout pass is synchronous and must not hop executors per word.
final class WordFeatureStore: @unchecked Sendable {
    static let shared = WordFeatureStore()

    private var cache: [String: WordFeatures] = [:]
    private let lock = NSLock()
    private let locale: CFLocale

    init(localeIdentifier: String = "en_US") {
        self.locale = Locale(identifier: localeIdentifier) as CFLocale
    }

    /// Features for a raw word token (may carry surrounding punctuation, which
    /// is stripped for the lookup key). Pure; cached by normalized form.
    func features(for token: String) -> WordFeatures {
        let key = Self.normalize(token)
        guard !key.isEmpty else { return .neutral }

        lock.lock()
        if let hit = cache[key] { lock.unlock(); return hit }
        lock.unlock()

        let lookup = WordFrequencyTable.lookup(key)
        let breaks = Syllables.breaks(of: key, locale: locale)
        let features = WordFeatures(
            zipfFrequency: lookup.zipf,
            // A contraction ("don’t") or a numeral is closed-class by
            // construction even though neither surface form is in the
            // hand-curated list — see WordFrequencyTable.Resolution.
            isFunctionWord: FunctionWords.contains(key) || lookup.impliesFunctionWord,
            syllableCount: Syllables.count(of: key, breaks: breaks),
            length: key.unicodeScalars.filter {
                CharacterSet.alphanumerics.contains($0)
            }.count,
            syllableBreaks: breaks,
            resolution: lookup.resolution
        )
        lock.lock()
        cache[key] = features
        lock.unlock()
        return features
    }

    /// Lowercase and strip leading/trailing non-alphanumerics, keeping inner
    /// apostrophes/hyphens (so "don't", "well-known" stay one form).
    static func normalize(_ token: String) -> String {
        let lowered = token.lowercased()
        let inner = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "'’-"))
        var scalars = Array(lowered.unicodeScalars)
        while let first = scalars.first, !CharacterSet.alphanumerics.contains(first) {
            scalars.removeFirst()
        }
        while let last = scalars.last, !CharacterSet.alphanumerics.contains(last) {
            scalars.removeLast()
        }
        return String(String.UnicodeScalarView(scalars.filter { inner.contains($0) }))
    }
}
