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

    /// Neutral features for an empty/punctuation-only token.
    static let neutral = WordFeatures(
        zipfFrequency: WordFrequencyTable.defaultZipf,
        isFunctionWord: false, syllableCount: 1, length: 0
    )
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

// MARK: - Syllable counting (system hyphenation, heuristic fallback)

enum Syllables {
    /// Approximate syllable count = hyphenation break count + 1. Falls back to
    /// a vowel-group heuristic where the locale has no hyphenation data (the
    /// call returns kCFNotFound), so it is never worse than a rough guess.
    static func count(of word: String, locale: CFLocale) -> Int {
        let letters = word.lowercased().filter { $0.isLetter }
        guard letters.count > 1 else { return 1 }

        let cf = letters as CFString
        let length = CFStringGetLength(cf)
        guard length > 1 else { return 1 }

        var breaks = 0
        var index = length
        // Walk backwards asking for the break allowed before `index`.
        while index > 1 {
            let loc = CFStringGetHyphenationLocationBeforeIndex(
                cf, index, CFRange(location: 0, length: length), 0, locale, nil
            )
            guard loc != kCFNotFound, loc > 0, loc < index else { break }
            breaks += 1
            index = loc
        }
        if breaks > 0 { return breaks + 1 }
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

        let features = WordFeatures(
            zipfFrequency: WordFrequencyTable.zipfOrDefault(for: key),
            isFunctionWord: FunctionWords.contains(key),
            syllableCount: Syllables.count(of: key, locale: locale),
            length: key.unicodeScalars.filter {
                CharacterSet.alphanumerics.contains($0)
            }.count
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
