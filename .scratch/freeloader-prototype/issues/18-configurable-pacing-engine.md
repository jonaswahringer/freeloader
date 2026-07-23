# Prototype: dynamically configurable per-word pacing engine

Type: prototype (HITL) — design-heavy
Status: open
Blocked by: 13

## Question

Today the pacing cursor's dwell-per-word is a single weighted-WPM heuristic (longer words take longer — from ticket 05). That default behavior is fine and should stay, but the mechanism is hard-coded and not extensible. Refactor pacing into a **composable per-word timing engine**: the time the cursor rests on each word is produced by a pipeline of scoring functions over precomputed, per-word features, so new pacing strategies can be added and tuned without rewriting the cursor.

Target extensibility (strategies we want to be able to plug in later, not necessarily all ship now):

- **Word difficulty / entropy** — rare, high-entropy, or unfamiliar words dwell longer; common words move faster.
- **Function vs. content words** — articles, prepositions, and pronouns can be sped through or grouped; content words get the focus.
- **Grouping** — collapse easy adjacent words (e.g. "of the", "in a") into a single quick sweep instead of pacing each individually.
- **Structural classes** — headings (ticket 17), sentence/paragraph ends, and punctuation get their own dwell rules. Note: a structural class must be able to express **hold** (pause playback until the user nudges play), not just a duration multiplier — user evidence in ticket 17 shows section/chapter ends need an auto-stop or a much longer wait, not a scaled dwell.

Design constraints:

- Must render locally and **instantly** — feature extraction runs off-main in the ChapterBuilder actor (ticket 12) and is cached per chapter; the cursor only reads precomputed per-word timing/feature data. No per-word or per-page LLM latency on the reading path.
- Shares its per-word feature store with ticket 15 (smarter bionic emphasis) — both want "how hard / important is this word"; compute it once, let emphasis and pacing each consume it. If ticket 15's research lands first, reuse its recommended importance signal.
- Every strategy's contribution is a tunable weight (extend PacingTunables) so the user can dial strategies up/down and taste-test; the current weighted-WPM curve is the default profile.

Decisions to resolve in the prototype:

- The engine's shape: a list of scorers each returning a multiplier/offset for a word's base dwell, composed into a final duration — vs. a simpler feature→weight dot-product. Keep it small but genuinely pluggable.
- Which feature set is cheap enough to precompute for every word (length, frequency-table lookup, function-word membership, syllable count) vs. what needs offline LLM/wiki assist and should be deferred.
- How grouping interacts with the magnifier and click-to-scrub (a grouped run still needs individual word frames for selection/magnification).

Depends on ticket 13 because the pacing/position model is being reworked by infinite scroll; related to ticket 15 (shared word-difficulty data) and ticket 17 (headings as a pacing class).
