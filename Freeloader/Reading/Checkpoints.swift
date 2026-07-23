import Foundation

// Prototype ticket 19: automatically-dropped checkpoints + low-friction
// back-navigation. A checkpoint is a natural "I was here" anchor, dropped as
// the cursor crosses structural boundaries (paragraph / section / chapter
// starts — see `ReadingView.maybeCheckpointBoundaryCrossing`) and at natural
// pause points (pause pressed, a HOLD engages, the reader scrubs, jumps via
// a note/resume, or switches chapters — see the call sites in
// `ReadingView.swift`), so LEFT ARROW always has somewhere sensible to walk
// back to.
//
// GRANULARITY / TIERING DECISION: a FLAT bounded stack of recent checkpoints
// across all three boundary kinds, not a tiered Back (paragraph → section →
// chapter on successive presses). The ticket's own Behavior section already
// leans flat ("keep a small bounded history stack" — ticket 19, line 14);
// the alternative considered was tiering. Rationale for flat:
//   • A tiered Back needs the reader to track which tier the NEXT press
//     lands on (does press 3 jump a paragraph, or suddenly a whole
//     chapter?) — that's a mental model cost the zero-chrome page shouldn't
//     ask for. A flat recency stack needs none: "Back walks up the trail
//     you actually left."
//   • It self-balances without extra machinery: read continuously through
//     one section and the last few slots are naturally paragraph starts
//     (exactly right for "re-read the last few paragraphs"); cross a
//     section/chapter boundary and THAT anchor claims a slot the instant
//     it's crossed, so a few Backs later a real chapter switch legitimately
//     surfaces — tiering that same behavior explicitly would just be
//     reproducing what recency already gives for free.
//   • Dedupe (`minWordGap`) is what keeps 3-5 presses meaningful — without
//     it, five presses could all land within one paragraph. See `isNear`.
// Known tradeoff (documented, not fixed here): a long unattended read can
// evict an old section/chapter anchor out of the 5-slot window before the
// reader ever gets to it, if enough paragraph starts are crossed first —
// accepted for this prototype; a weighted-retention stack (never evict a
// section/chapter-tier entry for a paragraph-tier one) is the natural
// follow-up if the taste pass wants coarser anchors to survive longer.
//
// PERSISTENCE DECISION: SESSION-ONLY. The ticket frames checkpoints
// explicitly as "finer-grained in-session history on top of" the persisted
// resume position (ticket 16, line 24) — the stack lives in ReadingView's
// `@State` and is discarded with the view/session; SwiftData
// `ReadingPosition` remains the only durable value. Rationale: checkpoints
// answer "where did I just come from in THIS sitting", which stops being a
// meaningful question once the book is closed and reopened (ticket 16's
// resume prompt already owns "where was I across sessions").
struct Checkpoint: Equatable {
    let chapterIndex: Int
    let wordIndex: Int
}

enum CheckpointTunables {
    /// "3-5 checkpoints" per the ticket; 5 is the generous end so a few
    /// paragraph-scale hops don't starve a section/chapter hop that follows.
    static let maxDepth = 5
    /// Dedupe radius, in words, WITHIN THE SAME CHAPTER: a new drop (or a
    /// scrub) that lands this close to the existing anchor is "the same
    /// spot" and is skipped/collapsed — keeps a screenful of short
    /// paragraphs, or a small scrub, from filling the stack with
    /// near-identical entries. Roughly two short lines of prose.
    static let minWordGap = 24
}

/// Bounded back/forward history of checkpoints. Pure value type — ReadingView
/// owns one as `@State` and mutates it through these methods; no SwiftUI/
/// platform dependency, so it's trivially previewable/testable on its own.
struct CheckpointStack: Equatable {
    private(set) var back: [Checkpoint] = []
    private(set) var forward: [Checkpoint] = []

    var canGoBack: Bool { !back.isEmpty }
    var canGoForward: Bool { !forward.isEmpty }

    /// Record a natural anchor. Deduped against the most recent entry (see
    /// `CheckpointTunables.minWordGap`) so repeated anchors from the same
    /// screenful of text collapse into one. A genuine new drop clears the
    /// forward stack — browser-history semantics: once the reader has moved
    /// on to a new anchor, "forward" no longer points anywhere coherent.
    mutating func drop(_ checkpoint: Checkpoint) {
        if let last = back.last, isNear(last, checkpoint) { return }
        back.append(checkpoint)
        if back.count > CheckpointTunables.maxDepth { back.removeFirst() }
        forward.removeAll()
    }

    /// Walk back to the most recent checkpoint that isn't effectively where
    /// `current` already is. Repeated calls (repeated Left Arrow presses)
    /// keep consuming the stack — a paragraph back, then a section, then a
    /// chapter, without hunting. `current` is pushed onto `forward` so a
    /// forward jump can retrace the steps.
    mutating func goBack(from current: Checkpoint) -> Checkpoint? {
        while let candidate = back.popLast() {
            guard !isNear(candidate, current) else { continue }
            forward.append(current)
            if forward.count > CheckpointTunables.maxDepth { forward.removeFirst() }
            return candidate
        }
        return nil
    }

    /// Retrace one step forward (optional per the ticket — shipped because
    /// it was trivial once the stack tracks a forward trail). `current`
    /// returns onto `back` so Back/Forward stay symmetric.
    mutating func goForward(from current: Checkpoint) -> Checkpoint? {
        guard let candidate = forward.popLast() else { return nil }
        back.append(current)
        return candidate
    }

    private func isNear(_ a: Checkpoint, _ b: Checkpoint) -> Bool {
        a.chapterIndex == b.chapterIndex
            && abs(a.wordIndex - b.wordIndex) < CheckpointTunables.minWordGap
    }
}
