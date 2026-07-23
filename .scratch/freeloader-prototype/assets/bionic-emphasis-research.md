# Research: smarter bionic emphasis

Ticket: [15-smarter-bionic-emphasis.md](../issues/15-smarter-bionic-emphasis.md)
Grounded in: `Freeloader/Reading/ChapterBuilder.swift` (`Bionic.prefixCount`, `Bionic.boldPrefixEnd`), ticket 04's approved visual language (serif, bold prefix full ink / tail 62% opacity, wide kern gaps), ticket 12 (off-main precompute + LRU cache), ticket 18 (shared per-word feature store).

## TL;DR recommendation

Replace the flat character-count prefix table with a **continuous, frequency-weighted prefix length, boundary-snapped to a syllable break**, and defer sentence-level salience to a later ticket. Concretely:

1. **Frequency-weighted bold length** (core mechanism) — rank 1
2. **Function-word discount folded into the frequency curve**, not a separate on/off rule — rank 1 (same mechanism, see below)
3. **Syllable-aware boundary snapping** via `CFStringGetHyphenationLocationBeforeIndex` — rank 2, cheap legibility refinement on top of (1)
4. **Sentence-level salience / keyword extraction** — rank 3, defer; reuse the wiki's per-chapter key-ideas pass rather than building a new local NLP step, and only once (1)-(3) are shipped and felt

Data needed: one bundled word-frequency table (Zipf scores), one small closed-class function-word list, zero new data for syllables (system API), nothing new for sentence salience (reuse existing wiki output, later).

## 1. What the literature actually supports

### Bionic Reading's specific claim doesn't hold up

Bionic Reading (the commercial product/font this feature is modeled on) claims that bolding roughly the first 40–60% of each word creates "fixation points" that let the brain complete the rest of the word, speeding reading. The ticket's premise — a 2022 replication found no speed benefit — holds up against everything findable now:

- **"No, Bionic Reading does not work"** (ScienceDirect, 2024) is a direct eye-tracking test of the core claim: bolding the first half of words did *not* facilitate reading relative to bolding other positions, and produced a *cost* relative to plain, unbolded text.
- **"To boldly go where no text has gone before"** (Attention, Perception, & Psychophysics, 2025) found Bionic-formatted text did not significantly change fixation durations, fixation counts, or reading speed relative to standard text.
- A 2025 eye-tracking usability study across mediums found the same null result: no significant difference in reading speed or comprehension between Bionic and standard text.

### Why the mechanism doesn't work: optimal viewing position (OVP) research

Bionic Reading's theoretical premise is that bold marks the "optimal fixation point" so the eye lands there and reads faster. Psycholinguistics already has a well-established, decades-old literature on this — optimal viewing position (OVP) and preferred landing position (PLP):

- Readers already land close to the OVP (near word-middle, slightly left-of-center for longer words) *without any typographic cue* — it's a property of the oculomotor system, not something text formatting needs to induce.
- The eye-tracking studies above specifically checked whether bolding shifts landing position, and found it does **not** — readers target their normal preferred landing position regardless of where the bold is.
- So Bionic-style bolding isn't wrong because rare/hard words need more help and it doesn't give it — it's wrong because it's solving a problem (finding where to land in a word) that skilled readers don't have.

### What *does* predict fast/slow, skipped/fixated words

The eye-movement literature (Rayner-tradition reading research) converges on a small set of robust, replicated predictors of reading speed at the word level, and these are the actual raw material for a better emphasis or pacing signal:

- **Word frequency** is the single most robust predictor of gaze duration and fixation time — high-frequency words are read faster and skipped more often than low-frequency words of the same length.
- **Word length** predicts fixation probability and skipping — short words are skipped far more often than long ones.
- **Predictability / contextual constraint** — words predictable from context are more often skipped and fixated more briefly when they are fixated.
- **Parafoveal preview** — skilled readers extract orthographic (and to a lesser extent lexical/semantic) information about the *next* word before fixating it, which is a major reason short/frequent/predictable words get skipped at all. About a third of all words in continuous text are skipped this way.

Function words (articles, prepositions, pronouns, conjunctions) are skipped disproportionately often, but the causal driver in the literature is that they are *short and extremely high-frequency*, not that they belong to a grammatical category per se. That distinction matters for design: **a continuous frequency signal captures nearly all of the "skip the function words" effect automatically**, without needing a brittle categorical rule as the primary mechanism.

### Net evidence takeaway

- There is no evidence base for "bold a fixed fraction of every word's characters" as a speed intervention — the current `Bionic.prefixCount` table is doing something with no literature behind its specific effect, though it's also not shown to be *net negative* for this app's actual use case (pacing/ADHD scaffolding, not raw speed).
- There *is* a robust, decades-deep evidence base for **frequency and length driving effortless vs. effortful word processing** — which argues for making emphasis proportional to how "costly" a word already is to skilled readers, rather than flat-rate per word.
- Redirect the effort from "chase the debunked bionic-speed claim harder" to "use emphasis to mark words that cost real readers real fixation time" — a legibility/comprehension-scaffolding goal, which is a defensible, different claim than Bionic Reading's original (refuted) speed claim.

## 2. Candidate strategies evaluated

### A. Skip function words entirely

- **Evidence**: grounded — function words are disproportionately skipped in skilled reading — but the causal story is frequency+length, and treating "function word" as a hard binary is an approximation of that, not the underlying mechanism.
- **Implementation cost**: very low. A closed-class list (~150–300 English words: articles, prepositions, pronouns, conjunctions, common auxiliaries/modals) is trivial to bundle and do O(1) lookups against.
- **Data dependency**: one small hand-curated or stopword-list-derived array. No frequency table needed on its own.
- **Risk**: binary emphasis is visually jarring (a word is either normal bold or invisible-bold) and doesn't scale — "the" and "somewhat" get the same treatment, which is wrong. Also duplicates most of what a frequency scheme already gives you.
- **Verdict**: don't ship as an independent toggle. Fold it in as a **floor/correction** inside the frequency-weighted scheme (below) rather than a separate mechanism — cheap enough to add for free.

### B. Bold length weighted by importance/frequency (rare words → more emphasis)

- **Evidence**: strongest of the four candidates. Frequency is the most replicated single predictor of reading cost in the eye-movement literature; weighting emphasis by frequency directly targets the words that actually cost skilled readers time, instead of flattening everything to one rule.
- **Implementation cost**: moderate, one-time. Needs a bundled frequency table; the per-word lookup itself is a hash-map read, negligible next to the existing per-word `AttributedString` allocation cost that ticket 12 already made feel instant.
- **Data dependency**: a word-frequency table with **Zipf scores** (log-scale frequency, 1–7, low = rare, high = frequent) — the SUBTLEX family (SUBTLEX-US for American English, SUBTLEX-UK for British) is the standard academic source, built from large subtitle corpora, ~30–74k word forms, freely available for this kind of use, and already the reference democratized by cognitive-science tooling generally. Trim to the most common ~30–50k lowercase word forms and ship as a compact bundled resource (a flat `[String: Float]` plist/binary is plenty; no runtime network, no LLM).
- **Verdict**: this is the core mechanism. Rank 1.

### C. Syllable-aware prefixes (bold whole first syllable, not a character count)

- **Evidence**: no direct study found on syllable-vs-character bold boundaries and reading speed — the entire premise that boundary placement affects speed is undermined by the OVP findings above (bolding position doesn't move landing position either way). This is a **legibility/aesthetics** argument, not a speed argument: a character-count cut can bisect a syllable or digraph mid-way in a way that reads awkwardly at a glance, independent of any speed effect.
- **Implementation cost**: very low, and elegant — Apple ships `CFStringGetHyphenationLocationBeforeIndex`, a CoreFoundation API that returns valid hyphenation break points for a string given a `CFLocale`, with data available for English (US/GB), French, German, Italian, Spanish, Dutch, and Russian. No bundled data file needed; it's a system call. Given a target character-count boundary (from strategy B), snap it to the nearest hyphenation point at or before that index.
- **Data dependency**: none beyond the system's built-in hyphenation dictionaries.
- **Risk / fallback**: for languages/scripts without hyphenation data, the call simply returns nothing usable — fall back to the raw character-count boundary, which is exactly today's behavior. This makes the strategy strictly additive: it can never make an unsupported language worse than the status quo.
- **Verdict**: cheap refinement layer on top of B, not a replacement for it. Rank 2.

### D. Sentence-level salience (keyword-per-sentence, precomputed per chapter)

- **Evidence**: not eye-movement literature directly, but a well-established NLP practice — unsupervised keyword/keyphrase extraction (RAKE, TextRank) is standard, lightweight, and requires no training data or network call. RAKE in particular is fast (roughly 6x faster than TextRank in published benchmarks) and language-independent in its basic form. This strategy captures something frequency tables structurally can't: **local/contextual importance** — e.g. a protagonist's name or a book-specific technical term is "rare" globally but becomes the single most important word in this chapter.
- **Implementation cost**: highest of the four. Two viable paths:
  - **Local/offline NLP**: run RAKE or a simple TF-IDF pass over each chapter's text at build time (stopword list + co-occurrence scoring) — no LLM, but it's new code, new tuning, and a second offline pass to maintain.
  - **Reuse existing wiki output**: ticket 07's background wiki pipeline already produces per-chapter key-ideas/glossary markdown via the offline LLM pass — that's an *existing* source of "what matters in this chapter" and adding a keyword list to that output is incremental, not a new LLM latency path (still offline/background, never per-page).
- **Data dependency**: either a stopword list + local scoring code (path 1) or an addition to the wiki manifest's per-chapter output (path 2).
- **Risk**: whichever path, this needs a **hard fallback** to strategy B/C when salience data isn't available yet (wiki generation is async and can lag or fail per the map's "not yet specified" wiki-robustness notes) — the reading view must never block or flicker waiting on this.
- **Verdict**: valuable, but it's the strategy with the most moving parts and the most failure modes, and it layers on top of (not replaces) frequency-based emphasis. Defer past the initial implementation ticket; revisit once the frequency+syllable version has been felt and (if wanted) once ticket 07's wiki output is a reliable, always-available substrate. Rank 3.

## 3. Constraint check

- **Local, instant, precomputed off-main**: satisfied by all of B/C — both are pure functions over a bundled table + a system API, computed once per unique word inside `ChapterBuilder`'s existing off-main build path (ticket 12), no different in kind from today's `Bionic.prefixCount`. D needs an explicit availability check but never blocks the render path.
- **Stays legible within the bold-prefix/62%-tail design**: unaffected. Only the split point between the bold head and the 62%-opacity tail changes; the two-tier ink treatment from ticket 04 (`bionicWord`'s `head`/`tail` split, full ink vs. `ReadingPalette.inkFaded`) is untouched.
- **English-first, doesn't hard-block other languages**: both frequency and hyphenation strategies degrade gracefully — unknown-language word not in the frequency table falls back to "treat as rare" (today's max-emphasis behavior), and unsupported hyphenation locales fall back to the existing character-count boundary. Nothing new breaks for non-English text; it just doesn't get the enhancement yet.

## 4. Shared per-word feature signal for ticket 18

Ticket 18 (configurable pacing engine) wants the same "how hard/important is this word" data for dwell-time weighting. Recommend one shared, word-intrinsic feature bundle, computed once and cached independently of position (these are properties of the *word type*, not its occurrence, so they can be cached process-wide by lowercase word string rather than recomputed per chapter):

```
struct WordFeatures: Sendable {
    let zipfFrequency: Float   // 1–7 from the bundled SUBTLEX table; default ~1.5 for
                               // out-of-vocabulary words (proper nouns, jargon) — treat
                               // unknowns as rare, preserving today's max-emphasis behavior
    let isFunctionWord: Bool   // closed-class list lookup
    let syllableCount: Int     // derived from CFStringGetHyphenationLocationBeforeIndex
                               // break count + 1; falls back to a length heuristic where
                               // hyphenation data is unavailable
    let length: Int            // already available today
}
```

- **Ticket 15 (bionic emphasis)** consumes `zipfFrequency` + `isFunctionWord` to size the bold prefix, and `syllableCount`/hyphenation breaks to snap its boundary.
- **Ticket 18 (pacing)** consumes `zipfFrequency` + `isFunctionWord` + `syllableCount` (+ its own structural classes: headings, punctuation) to weight dwell time.
- Both surfaces read the *same* underlying difficulty signal, so a single mental model ("how costly is this word to a skilled reader") drives two different renderings, and tuning the frequency table or function-word list once affects both consistently — exactly the shared-store goal ticket 18 asks for.
- Compute location: a `WordFeatureStore` (actor or plain cache, same shape as `ChapterBuilder`'s LRU) that both `ChapterBuilder` and the future pacing engine call into, keyed by lowercase word string, backed by the bundled frequency table + function-word list + on-the-fly hyphenation lookups. No LLM in this path at all.

## 5. Concrete algorithm for the follow-up prototype ticket

Replace `Bionic.prefixCount(letters:)`'s flat table with a continuous, frequency-informed formula, then snap the result to a syllable boundary:

```
zipf = WordFrequencyTable.zipf(for: word.lowercased()) ?? 1.5   // unknown → treat as rare
isFunctionWord = FunctionWordList.contains(word.lowercased())

importance = isFunctionWord
    ? 0.15                                             // floor, never fully invisible —
                                                        // keeps the page's visual rhythm/kern
                                                        // grid from ticket 04 intact
    : clamp((7.0 - zipf) / 6.0, 0.15...1.0)            // low zipf (rare) → importance→1
                                                        // high zipf (frequent) → importance→0.15

targetCount = max(1, Int((Double(letters) * 0.5 * importance).rounded(.up)))
boldEnd = CFStringGetHyphenationLocationBeforeIndex(word, targetCount, locale)
          ?? boldPrefixEnd(of: word, count: targetCount)   // today's char-count fallback
```

- `0.5` and the `0.15...1.0` importance range are tunable constants (same spirit as `PacingTunables`/`MagnifierTunables` elsewhere in the codebase) — expose them so the user can taste-test in the follow-up ticket rather than hard-coding a single feel.
- The **never-fully-invisible floor (0.15)** matters for the approved visual language: ticket 04's wide-kern, stepping-stone reading rhythm depends on every word having *some* bold anchor; a fully unbolded function word would create visual "holes" in the page texture. This preserves that even though the evidence would technically support near-zero emphasis for "the"/"and"/"of".

**Data files/tables needed:**
1. Bundled word-frequency table (SUBTLEX-US or SUBTLEX-UK, trimmed to ~30–50k common lowercase word forms with Zipf scores) — one-time asset build, no runtime network.
2. Small closed-class function-word list (~150–300 entries) — hand-curated or derived from a standard English stopword list.
3. Nothing new for syllables — `CFStringGetHyphenationLocationBeforeIndex` with the chapter's locale (default `en_US`) is a system call.

**Fallback behavior (all additive, never worse than today):**
- Word not in frequency table → importance defaults to "rare" (≈1.0), matching current max-emphasis behavior.
- Locale has no hyphenation data → skip the syllable snap, use the raw character-count boundary (today's exact behavior).
- No function-word list for a language → importance comes from frequency alone, no floor applied.
- Sentence-level salience (strategy D) unavailable/not yet generated → simply not consulted; B/C alone already produce a complete, shippable result.

## Sources

- [No, Bionic Reading does not work](https://www.sciencedirect.com/science/article/pii/S0001691824001811) (ScienceDirect, 2024)
- [To boldly go where no text has gone before: The effects of boldface letters on eye movements in reading](https://link.springer.com/article/10.3758/s13414-025-03067-w) (Attention, Perception, & Psychophysics, 2025)
- [Usability of Bionic Reading on Different Mediums: Eye-Tracking Study](https://doi.org/10.1177/21582440251376158) (2025)
- [Parafoveal preview differentially modulates word frequency and contextual predictability effects during reading](https://pmc.ncbi.nlm.nih.gov/articles/PMC12924140/)
- [The effect of contextual plausibility on word skipping during reading](https://www.sciencedirect.com/science/article/abs/pii/S0010027720300032)
- [Eye Movements and Word Skipping During Reading: Effects of Word Length and Predictability](https://www.researchgate.net/publication/50998445_Eye_Movements_and_Word_Skipping_During_Reading_Effects_of_Word_Length_and_Predictability)
- Optimal viewing position / preferred landing position literature (ScienceDirect Topics overview; "What determines the eyes' landing position in words?"; "Optimal landing position in reading isolated words and continuous text", *Attention, Perception, & Psychophysics*)
- [SUBTLEX-UK: A new and improved word frequency database for British English](https://www.tandfonline.com/doi/full/10.1080/17470218.2013.850521) (van Heuven, Mandera, Keuleers, Brysbaert, 2014) — Zipf scale background
- [CFStringGetHyphenationLocationBeforeIndex](https://developer.apple.com/documentation/corefoundation/1542693-cfstringgethyphenationlocationbe) (Apple Developer Documentation)
- [Rapid Keyword Extraction (RAKE) Algorithm in Natural Language Processing](https://www.analyticsvidhya.com/blog/2021/10/rapid-keyword-extraction-rake-algorithm-in-natural-language-processing/); [Keyphrase Extraction from Document Using RAKE and TextRank Algorithms](https://nikita-mangwani102737.medium.com/keyphrase-extraction-from-document-using-rake-and-textrank-algorithms-d3796794ea5e)
