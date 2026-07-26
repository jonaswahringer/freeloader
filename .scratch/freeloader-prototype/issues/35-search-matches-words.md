# Task: search finds letters, not words

Type: task (AFK)
Status: **closed** 2026-07-26 — done, verified live on the real book
Blocked by: —

## Question

The user reported it as a regression (2026-07-26): *"Search seems broken again."*

It is broken, and it has been since [ticket 33](33-book-search.md) shipped — nothing
regressed, the defect was there on day one and only shows up on a query nobody in that
ticket happened to type. `BookSearchIndex.matchLength` matched a single-word query with

```swift
tokens[i].contains(first)
```

a plain substring test over the token. Ticket 33 chose it deliberately and said why in the
comment: a substring buys stemming (`entrop` finds *entropy* and *entropic*) and makes
trailing punctuation free (`entropy` finds `entropy,`) without a second folded index.

Both of those are real. What the comment did not account for is that a substring also
matches in the **middle** of a word, and English suffixes are common enough that this turns
ordinary queries into noise generation. Measured on the real store, *The Pragmatic
Programmer*:

| query | matches before | what they actually were |
|---|---|---|
| `king` | **219** | `looking`, `thinking`, `taking`, `working`, `ticking`, … |

The two headings the same query "found" were *Critical Thinking* and *Checking the
Balance* — title matching used the same primitive (`haystack.contains(...)`).

## What has to be decided

1. **Prefix, or something cleverer.** Anchoring to the token's start kills the noise, but
   naively it also kills `“broken` and `well-known`, which the substring test found for
   free.
2. **What happens to phrases.** The phrase path is a different code path
   (`hasSuffix` / equality / `hasPrefix`) and was not implicated — but it must not change
   its results, because ticket 33 verified those against a real oracle.
3. **Whether stemming survives.** `entrop` → *entropy* is a stated feature of the search,
   not an accident.

## Answer

**Match at word starts, not anywhere.** New `BookSearchIndex.startsWord(_:_:)` asks whether
the needle begins a word inside the token — where a word begins at index 0 or just after a
character that is neither a letter, a digit nor an apostrophe.

That single predicate now serves the single-word path, both anchored ends of the phrase
path, and title matching, so there is one definition of "matches" instead of three that can
drift.

### Why boundary-scanning rather than trimming the token

Trimming punctuation off each end and then testing `hasPrefix` would have been shorter, and
wrong in both directions: it would still fail `window—a` and `well-known` (interior
boundaries), and it would build a second string per token on the hot path. Scanning
boundary positions keeps every one of ticket 33's stated wins:

- **Stemming survives** — a prefix keeps everything to its right, so `entrop` still finds
  *entropy* and *entropic*.
- **Trailing punctuation still costs nothing** — `entropy` still finds `entropy,`, for the
  same reason.
- **Leading punctuation is still free** — `broken` still finds `“broken`, because the
  opening quote *is* a boundary.

The apostrophe is deliberately **not** a boundary: excluding it is what stops `t` matching
inside `don’t`, while `king` still finds `King’s` (the apostrophe is to the right of the
match, where a prefix does not care).

The map's standing fog about `dont` vs `don’t` is untouched by this and stays fog — that
one is about folding *inside* a word, a different question from where a word starts.

### Phrases got one repair, not a rewrite

Interior words of a 3+ word phrase were compared with `!=` against the raw token, so *dead
programs tell* could not match `dead programs, tell`. They are now compared with their
wrapping punctuation stripped (`String.trimmedOfPunctuation`). Both anchored ends moved to
`startsWord`.

### Verified live, before and after, on the real store

| query | before | after |
|---|---|---|
| `king` | 219 matches, ~all `-king` suffixes | **5 matches** — `King’s men`, `the king’s horses`, `Gordius, the King of Phrygia`, `United Kingdom` |
| `broken window` (phrase) | 1 title · 19 matches | **1 title · 19 matches — byte-identical** |

The phrase count being *unchanged* is the load-bearing half of that table: it is what says
the anchoring change did not quietly narrow the feature. The `broken window` result set
includes `“Broken Window” Theory` with curly quotes and `broken window.` with a full stop,
so the punctuation cases are exercised by the same run rather than argued for.

Both were driven on screen in the running app (⌘F, typed query, read the result list), not
inferred from a unit test — see the note on harness below.

### Incidental

- Search cost is unchanged in the direction that matters: `startsWord` fails at offset 0
  for almost every token and stops, where `contains` scanned the whole token. Ticket 33
  measured 1–20ms per query and decided there was no case for an index; that decision
  stands.
- The result cap (`maxBodyHits = 200`) is now almost never reached by a real query, which
  is the point — "First 200 of 219 matches" was the panel honestly reporting a flood of
  garbage.

### Harness note — this Mac can now be driven and seen

Ticket 34 recorded "not seen by an agent (no screenshots)". That is **no longer true**:
`screencapture` works, and a 60-line Swift `CGEvent` driver (click / drag / key / scroll,
in logical screen points) drives the app reliably. Drag-selection, ⌘F, chapter jumps and
result clicks were all performed by the agent this session. Two things worth carrying:

- A synthetic *double*-click has to be one event with `clickCount = 2`; two clicks 0.4s
  apart are two cursor moves, and the app correctly treats them as such.
- `osascript … keystroke` does reach the app once it is genuinely frontmost, which is the
  cheaper path than ticket 34's `postToPid` when focus is not contested.
