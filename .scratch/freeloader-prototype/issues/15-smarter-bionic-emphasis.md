# Research: smarter bionic emphasis (beyond first-syllable-of-every-word)

Type: research (AFK)
Status: done
Blocked by: (none)

## Question

The current bionic rendering bolds a fixed prefix of every word, which flattens emphasis — everything shouts equally. Research better emphasis strategies and recommend one (or a ranked shortlist) for Freeloader:

- What does the literature/practice say about bionic-style reading aids? Is there evidence on prefix-bolding effectiveness, and on selective emphasis (content words vs. function words)?
- Candidate strategies to evaluate: skip function words (articles, prepositions, pronouns) entirely; weight bold length by word importance/frequency (rare words get more emphasis); syllable-aware prefixes (bold whole first syllable rather than a character count); sentence-level salience (keywords per sentence, possibly precomputed per chapter — the wiki pipeline/ClaudeService could supply importance data offline, but must not add per-page LLM latency).
- Constraints: must render locally and instantly from cached data (ChapterBuilder actor precomputes off-main); must stay legible with the existing bold-prefix/62%-tail ink design from ticket 04; English-first but shouldn't hard-block other languages.

Deliverable: a markdown summary in assets/ comparing strategies (evidence, implementation cost, data dependencies) with a concrete recommendation, so a follow-up prototype ticket can implement it and let the user judge the feel.

## Answer

Resolved 2026-07-23. The Bionic Reading speed claim (and its "bold marks the optimal fixation point" mechanism) doesn't hold up — multiple eye-tracking studies (2024–2025) find no speed/comprehension benefit and no shift in landing position from bolding, consistent with decades of optimal-viewing-position research showing skilled readers already land near the ideal spot without typographic cues. What *is* robustly evidence-backed is that word frequency and length predict fixation cost and skipping, so the recommendation swaps the flat character-count prefix table for a continuous **frequency-weighted prefix length** (Zipf score from a bundled SUBTLEX-derived table; unknown words default to "rare"), with a **function-word floor** folded into the same curve rather than a separate on/off rule, refined by **syllable-aware boundary snapping** via Apple's `CFStringGetHyphenationLocationBeforeIndex` (graceful per-language fallback to today's char-count behavior). Sentence-level salience (RAKE/TextRank, or reusing the wiki's per-chapter key-ideas pass) is evidence-adjacent but the highest-cost, most-failure-prone option — deferred to a later layer. Proposes a shared `WordFeatures` signal (zipfFrequency, isFunctionWord, syllableCount, length) computed once off-main and cached by word string, for both this ticket and ticket 18's pacing engine to consume. Full comparison, algorithm, data files, and fallback behavior: [assets/bionic-emphasis-research.md](../assets/bionic-emphasis-research.md).
