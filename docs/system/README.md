# Freeloader system docs

**The Swift app will be retired** once the new apps can import its library. Until then it is the app in use, and most of these docs describe it.

These docs describe how Freeloader behaves: what states it can be in, what moves it between them, and what it should do instead where the two differ. They contain no code. Each claim points to a file and line so it can be checked.

## How to read them

| Doc | What it answers | Status |
|---|---|---|
| [architecture.md](architecture.md) | The whole system in three pictures: today's app, the next apps, the shared core | Up to date on 25 December 2026 |
| [system-map.md](system-map.md) | What the parts of the Swift app are, who owns which data, and how the parts talk | Draft 1, to be challenged |
| [findings.md](findings.md) | What is broken, slow, or confusing, and which state or transition it lives in | Draft 1, seeded from the code read |
| [import-pipeline.md](import-pipeline.md) | From a file or URL to a structured book, and the analysis after it | Draft 1 |
| [claude-calls.md](claude-calls.md) | Claude callers, grounding, Define/Explain, notes, check-ins, latency | Draft 1 |
| reading-session.md | Reader states: playback, landings, overlays, presentation mode | Parked (D-3) |
| [redesign.md](redesign.md) | TypeScript core, MuPDF, Mac shell, AI relay, the book format, migration | Draft 1; steps 0-3 are built, see [packages](../../packages/README.md). So are the [Boox reader](../../apps/boox/README.md), without AI or notes, and a [test of the Mac app](../../apps/mac/README.md) |
| [boox-go-7.md](boox-go-7.md) | The Boox Go 7, Onyx's rules for e-ink, and what only the device can show | First session on the device done |
| [mac-test.md](mac-test.md) | Whether the Mac app can be built in react-native-macos and feel native, measured on a test app | Go, with conditions |
| [open-decisions.md](open-decisions.md) | The Mac shell and what its first test had to prove; the license options | Shell decided; license to be chosen before a build is shared |

## Method

1. **As-is.** Chart what the code does today.
2. **Should-be.** Write the intended behavior next to it. The sources are `WIP.md`, `CONTEXT.md`, the tickets under `.scratch/freeloader-prototype/`, and our sessions.
3. **Gap.** Each difference between the two goes in `findings.md`, tied to a state or transition.
4. **Redesign.** Only once the as-is picture holds.

## Evidence levels

Every finding carries one of these.

- **Live.** Seen in the running app.
- **Data.** Measured from the app's own records on the Mac mini, such as `claude-metrics.jsonl`, the wiki folder, or the store, read only.
- **Checked.** The lead read the cited code and confirmed the claim.
- **Researched.** Taken from a linked web source checked on the stated date. Versions and policies change, so re-check before relying on it.
- **Read.** Reported by a code-reading pass and not yet checked by hand. Treat it as a lead, not a fact.

Diagrams use Mermaid, which GitHub and most Markdown viewers render. The three in
[architecture.md](architecture.md) are SVG files, drawn by a script next to them.
