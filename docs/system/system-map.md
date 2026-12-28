# System map

*Draft 1, 2026-11-17. Built from the code at `86bc88f`. Not yet checked in the running app.*

> **This is the Swift app,** which is in use and will be retired once the new apps can import its library. The new ones are in [architecture.md](architecture.md) and [redesign.md](redesign.md).

Freeloader is a macOS-first SwiftUI reader. It turns PDFs, Markdown and static HTML sites into structured books, then reads them back with a paced, bionic cursor. Claude, run through the local `claude` CLI, adds study notes, Define/Explain answers and comprehension check-ins. Everything is stored locally.

## 1. The parts

```mermaid
flowchart LR
    subgraph In["Ways in"]
        F[Finder open]
        P[File panel / drop]
        L[Link prompt]
        C[Chrome extension]
    end

    subgraph Import
        BP[BookPreparer<br/>stages + progress cards]
        X[PDF / Markdown / HTML importers]
        SP[StructuredBookPersistence]
    end

    subgraph Store["Local storage"]
        SD[(SwiftData<br/>books, positions,<br/>threads, notes, results)]
        WK[(Wiki folder<br/>per book on disk)]
        UD[(UserDefaults<br/>tunables, widths)]
    end

    subgraph Library
        LV[Shelf + collections]
    end

    subgraph Reader
        RV[ReadingView<br/>playback, landings, overlays]
        LE[ChapterBuilder + LayoutEngine<br/>off-main caches]
    end

    subgraph Claude["Claude features"]
        G{{ClaudeService gate<br/>2 slots}}
        WG[Wiki generator]
        SC[Subject classifier]
        SR[Structure refiner]
        DE[Define / Explain]
        RT[Check-in + quiz]
    end

    F -->|preview| BP
    C -->|preview, URL only| BP
    P -->|import| BP
    L -->|import| BP
    BP --> X --> SP --> SD
    BP -->|warm caches| LE
    SD --> LV -->|open book| RV
    RV --> LE
    RV --> DE & RT
    LV -->|on import / count change| WG & SC & SR
    WG & SC & SR & DE & RT --> G
    WG --> WK
    DE & RT -->|read for grounding| WK
    SR -->|rewrites blocks in place| SD
```

| Part | Owns | Main files | Size |
|---|---|---|---|
| **Library** | The shelf, collections, every entry point, deletion | `Library/LibraryView.swift` | 1.3K lines |
| **Import** | Sources to structured books, progress cards, warm-up | `Import/*` | 5.5K lines |
| **Reader** | Playback, scroll, landings, overlays, position saving | `Reading/*`; `ReadingView.swift` alone is 3.4K lines and the most-changed file (37 commits) | 13K lines incl. 6K frequency table |
| **Claude** | The CLI process, the gate, the wiki, grounding | `Claude/*` | 1.2K lines |
| **Discussion / Retention / Notes** | Define/Explain threads, check-ins, quizzes, notes | `Discussion/*`, `Retention/*`, `Notes/*` | 3.3K lines |
| **Chrome extension** | A reader view in Chrome, plus a URL handoff to the app | `ChromeExtension/*` | — |

## 2. Who owns which data

| Data | Lives in | Written by | Notes |
|---|---|---|---|
| Book, Chapter, Section blocks | SwiftData | Import; **also** the structure refiner, which rewrites blocks after import | The source file is not kept, so a book can't be re-extracted later |
| Reading position | SwiftData | Reader, every 25 words and on pause | One per book |
| Threads, notes, check-in results, drafts, quiz attempts | SwiftData | Discussion / Retention / Notes | All deleted with the book (cascade). Mostly saved by autosave only |
| Collections | SwiftData | Library | Deleting a collection moves its contents up one level; it never deletes books (ADR 0001) |
| Wiki notes (summary, glossary, key ideas per chapter) | `~/Library/Application Support/Freeloader/Wiki/<wikiID>/` | Wiki generator | Also the working folder for every Claude call about that book |
| Companion sessions | The CLI's own session store | `claude` CLI | Outside the wiki folder, so they outlive a deleted book |
| Stage timings, page width, CLI path | UserDefaults | Import, Reader | |
| Breadcrumbs, preparation cards, layout caches, checkpoints | Memory only | Library, Import, Reader | Lost on relaunch |

## 3. Book lifecycle

A book's life has two parts. First, how it arrives. Then, once kept, three background jobs enrich it.

```mermaid
stateDiagram-v2
    [*] --> Preparing: import or preview
    Preparing --> Failed: locked, scanned, malformed, duplicate (HTML only)
    Preparing --> [*]: Cancel before saving
    Failed --> [*]: Dismiss

    Preparing --> Preview: saved, opened from Finder or Chrome
    Preparing --> Kept: saved, imported to shelf

    Preview --> Kept: reader presses +
    Preview --> Discarded: reader closes the book
    Preview --> Discarded: next launch (sweep after crash)

    state Kept {
        [*] --> Enriching
        Enriching --> Enriched: wiki, subject, structure all done
        Enriching --> PartlyEnriched: a wiki chapter failed
        PartlyEnriched --> Enriching: next launch
    }

    Kept --> Deleted: delete, confirmed
    Discarded --> [*]
    Deleted --> [*]
```

**Notes on the chart**

- "Saved" happens before typesetting finishes. A preview opens while its warm-up is still running, and that warm-up's progress card sits on the shelf where nobody sees it.
- Cancel during typesetting only stops the warm-up. The book is already on the shelf (`Import/BookPreparer.swift:381`).
- Previews never start the background jobs. Pressing `+` starts them.
- **Enriching runs three jobs that share one background slot:** wiki (sonnet, up to 600 s per chapter, 2 tries), structure refiner (haiku, about 10 calls of about a minute each), and subject classifier (haiku, once). The wiki queue is one serial chain across the **whole library**, so a new book waits behind every other book's backlog.
- There is no "Enriched" signal in the UI. When the wiki finishes, its progress ring just disappears.
- **Deleted doesn't stop Enriching.** The wiki chain keeps running and writes the deleted book's folder back to disk (see F-04).

## 4. One Claude call

Every Claude feature goes through one gate in `ClaudeService`. The gate has two slots; background work may use only one of them.

```mermaid
stateDiagram-v2
    [*] --> Unavailable: no binary found
    [*] --> WaitingForSlot
    WaitingForSlot --> Running: slot free
    Running --> Replied: exit 0, valid JSON
    Running --> Failed: bad exit, bad JSON, max turns, not logged in
    Running --> TimedOut: watchdog SIGTERM (90 s interactive, 600 s wiki)
    Replied --> [*]
    Failed --> [*]
    TimedOut --> [*]

    note right of WaitingForSlot
        No Cancelled state anywhere.
        Closing a modal cancels the Swift task,
        but a queued call still starts and a
        running process keeps its slot.
    end note
```

What this means for the reader: press Stop on a Define twice, and the next Define waits behind two answers nobody will read (F-02).

## 5. Where the work runs

| On the main thread (blocks the UI) | Off the main thread |
|---|---|
| Saving a parsed book (every chapter and section insert) | PDF extraction, structuring, cover |
| Flattening the whole book into paragraphs, first open per launch | Markdown and HTML parsing |
| Inferring page vs focus stream, on **every** reader init, never saved | Chapter build and layout (actors with caches) |
| Library-wide scans whenever the book count changes | Claude processes |
| Reading wiki files to build a prompt, at the moment of the tap | Search index |
| Re-evaluating the whole reader body on **every word tick** | |

## 6. Patterns that cut across the parts

These show up in several subsystems. Each is one root cause behind a group of findings.

1. **Hidden state machines.** The reader holds about 45 separate `@State` fields. Playback is spread across `isPlaying`, `isCentering`, `heldBoundary` and `retention`; landings across five separate optionals. Combinations that should be impossible can happen, and several bugs are exactly that (F-01, F-03, F-06).
2. **Cancelling doesn't cancel.** Closing a modal, deleting a book, or resizing the window ends the Swift task. The work underneath keeps going: CLI processes, the wiki chain, layout passes (F-02, F-04, F-12).
3. **Caches that don't notice content changes.** The structure refiner rewrites a chapter's blocks after import, but the build, layout and search caches are keyed by chapter id, not content. The reader can show the old structure for the rest of the session (F-08).
4. **Heavy work on the main thread at moments the reader notices:** opening a book, tapping Define, every word tick (see section 5).
5. **Saves left to autosave.** Threads, notes, quiz scores and structure rewrites have no explicit save, so quitting right after can lose them.
6. **The docs have drifted.** `WIP.md` says Define/Explain uses sonnet with a 300 s timeout. The code uses haiku at low effort with 90 s (`Claude/ClaudeRouting.swift:39`, `Claude/ClaudeService.swift:139`).

## 7. Decisions

Settled in the pairing session on 2026-11-17.

| # | Decision | What it changes |
|---|---|---|
| D-1 | **One reader: the owner.** Mac first. An Android e-reader (Boox) is a planned second device and should work just as well. Sync matters later but isn't needed for the first alpha. | Distribution, sandboxing and onboarding are out of scope. Today's stack is Swift/SwiftUI with a local CLI, and none of it runs on Android. This is the biggest open question for the redesign. |
| D-2 | **A Finder double-click opens a preview.** Most files opened that way don't need AI analysis. | Keep the preview model and fix F-05 and F-17. Previews must not start AI work on their own. |
| D-3 | **Playback is parked.** It will be rethought from scratch later. | Reader playback findings stay logged but aren't worked on. Focus moves to the foundations: parsing and analysis, Claude integration, and Define/Explain/notes. |
| D-4 | **Claude spending isn't a concern.** The subscription covers it. | Judge Claude findings by latency, correctness and wasted slots, not by money. |
| D-5 | **The full app runs on both the Mac and the Boox.** Parsing and AI run on each device. | Parsing, structuring and analysis move into a shared cross-platform core. The Swift-only pipeline and the local CLI can't be the long-term home. |
| D-6 | **PDF quality comes from a new extraction engine**, not from more heuristics on PDFKit. | Choose an engine that gives per-character boxes and font flags and also runs on Android. MuPDF structured text is the first candidate. P-01 to P-04 are judged against the new engine rather than patched in place. |
| D-7 | **Day-to-day reading happens on the MacBook.** | The real Define, notes and check-in usage lives in the MacBook's store and metrics, which the Mac mini can't see. Until we have those, latency claims for interactive features stay unmeasured. |
| D-8 | **No live app checks for now.** | Evidence stays at Data, Checked or Read until the docs settle. |

## 8. Open questions

1. **AI on the Boox** and **the core's language** are proposed in [redesign.md](redesign.md): a TypeScript core, and a relay on the Mac mini with an API-key fallback. The core and the relay are built; the apps don't use the relay yet. Owner input so far: React Native / Expo, TypeScript or Go, and the relay or plugin as candidate transports.
2. **On-demand AI on previews.** D-2 rules out automatic AI work. Should Define/Explain still work inside a preview when you ask for it?
3. **Wiki visibility.** "No wiki UI" was an earlier decision. Should the reader at least see when a book's notes are ready, and be able to retry?
4. **Focus stream.** It quietly drops selection, notes, Define and search highlights. Is that acceptable while playback is parked, or does focus stream need those features?
