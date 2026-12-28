# Claude integration: Define, Explain, notes and check-ins

*Draft 1, 2026-11-17, at `86bc88f`. Built from the code, plus real metrics and store counts read on the Mac mini. Not yet checked in the running app.*

## 1. Every caller at a glance

All calls start the local `claude` CLI headless, one new process per call, through one gate with two slots. Background work may hold only one slot.

| Caller | Model · effort | Timeout · turns | Tools | Session | Output | Measured p50 / p90 |
|---|---|---|---|---|---|---|
| Wiki, per chapter | sonnet · medium | 600 s · 8 | none | — | JSON schema | 24 s / 37 s (74 calls) |
| Structure refiner | haiku · low | 90 s · 6 | none | — | JSON schema | 17 s / 37 s (70 calls) |
| Subject classifier | haiku · low | 120 s · 6 | Read | — | JSON schema | 19 s / 24 s (10 calls) |
| **Define / Explain** | haiku · low | 90 s · 12 | Read | kept, `--resume` | plain text | **no data** |
| **Check-in grade** | sonnet · **high** | 90 s · 12 | Read | — | JSON schema | **no data** |
| **Quiz set** | sonnet · **high** | 90 s · 12 | Read | — | JSON schema | **no data** |

**The interactive features have never been used on this Mac mini.** The store has 0 threads, 0 notes, 0 check-in results and 0 quiz attempts, and the metrics log has no companion or grading calls. Day-to-day reading happens on the MacBook (D-7). Its `~/Library/Application Support/Freeloader/claude-metrics.jsonl` holds the real numbers for the features that matter most.

**On the Boox** (D-5), none of this transport exists. The CLI can't run there. The [relay](../../packages/README.md#relay) is built for it, but the Boox app has no AI features yet.

## 2. Grounding: what the model sees

```mermaid
flowchart LR
    subgraph Inline["Pasted into the prompt"]
        R[Role prompt ~90 words]
        W[This chapter's wiki notes<br/>summary · glossary · key ideas<br/>~1.5–2.3K tokens]
        X[±350 words around the reader]
        Q[The selection + question]
    end
    subgraph Listed["Listed for the model to Read"]
        O[Other chapters' notes<br/>e.g. 66 paths for a 23-chapter book]
    end
    Inline --> M((claude -p))
    Listed -. tool turn .-> M
```

- The working folder is the book's wiki folder, so Read can reach the other chapters.
- **If the wiki isn't built yet,** the chapter notes are missing and only the ±350-word window grounds the answer. A new 23-chapter book takes about 23 minutes to finish its wiki.
- **Check-ins see ±350 words around the middle of the section.** 25 stored sections are longer than 700 words, so the grader never sees their opening or ending.
- **Mixed instructions:** the context block says "you do not need to Read them", but the check-in and quiz questions still say "Read the current chapter's notes". A code comment records that removing the Read turns cut a grade from 13–19 s to 7.5–10.7 s (`Claude/ContextAssembler.swift`). The leftover instruction can bring those turns back.

## 3. Define / Explain thread

```mermaid
stateDiagram-v2
    [*] --> Selected: drag-select words
    Selected --> Opening: Define or Explain in the pill
    Opening --> Thinking: thread saved (empty), context built on main
    Thinking --> Answered: reply
    Thinking --> Failed: error or timeout
    Thinking --> Answered: Stop (answer dropped, process keeps running)
    Failed --> Thinking: Retry
    Answered --> Thinking: follow-up (--resume session)
    Thinking --> Thinking: resume failed, resend fresh without history
    Answered --> Closed: close
    Failed --> Closed: close
    Closed --> Thinking: reopen from Record, no messages yet
    Closed --> Answered: reopen from Record, has messages
    Closed --> [*]
```

**Gaps against what it should do**

- **Nothing streams.** The reader sees dots, then a seconds counter after 8 s, then the whole answer at once. The installed CLI (2.1.306) supports `--output-format stream-json --include-partial-messages`.
- **Stop isn't a stop** (F-02). The process keeps its slot for up to 90 s.
- **The stale-session fallback** (F-15) fires on any process failure, and the fresh call drops the conversation so far.
- **Empty threads** (F-14) are saved before the first answer. Reopening one pays for the opening question again.
- **The pill is always offered**, even when the CLI is missing or logged out (F-16). The failure only shows after the click.
- **Focus stream has no selection**, so Define/Explain and notes don't exist there.

## 4. Notes

```mermaid
stateDiagram-v2
    [*] --> Composing: Note in the pill (pauses)
    [*] --> Saved: Save to notes on an answer
    Composing --> Saved: ⌘↵ (thought optional)
    Composing --> [*]: Cancel / Esc / scrim if empty
    Saved --> Jumped: pick in Notes popover
    Saved --> [*]: delete (confirm if it has text)
```

- **A note can't be edited.** Delete it and write it again.
- **Notes never reach Claude.** Your own thoughts don't ground Define/Explain or check-ins.
- **Notes don't appear in the Record panel**, which merges threads, check-ins and quizzes. There are three list surfaces with different contents (U-10).
- **No explicit save.** A note relies on autosave.
- **Anchors drift** if the structure refiner later changes the section's words (P-05).

## 5. Check-in and quiz

```mermaid
stateDiagram-v2
    [*] --> Composing: hold at section or chapter end<br/>guards: binary exists, ≥ 80 words, not graded
    Composing --> [*]: Not now (no trace)
    Composing --> Grading: Submit (draft saved first)
    Grading --> Feedback: verdict nailed / close / revisit
    Grading --> GradeFailed: error
    GradeFailed --> Grading: Retry
    GradeFailed --> [*]: Discard
    Feedback --> [*]: Keep Reading / Stay here
    Composing --> Generating: Quiz
    Feedback --> Generating: Quiz
    Generating --> Taking: 3 well-formed questions (set counted)
    Generating --> QuizFailed: error or malformed (set not counted)
    Taking --> Scored: submit, scored locally
    Scored --> Generating: another set
    Generating --> Exhausted: 5 sets used
```

- **Check-ins depend on playback holds.** Playback is parked (D-3), so the trigger for check-ins is parked with it. A check-in can't be reached any other way: there's no "check me on this section" action.
- **Text typed but not submitted is lost** when you switch to the quiz.
- **Sonnet at high effort** for a 2–4 sentence grade is probably the largest latency cost here. It's untested.

## 6. Latency opportunities, ranked

| # | Change | Expected effect | Evidence |
|---|---|---|---|
| 1 | Stream Define/Explain answers | First words in seconds instead of the full wait | CLI supports it (checked `claude --help`) |
| 2 | Cancellation that kills the process and frees the slot | The next ask never waits behind abandoned ones | F-02, checked in code |
| 3 | Remove tools properly: `--tools ""` for no-tool lanes, `--tools Read` where needed, plus `--strict-mcp-config` | Smaller fixed prompt per call. Haiku calls at 17–19 s p50 suggest a large fixed overhead | Inferred from cost per call; needs an A/B |
| 4 | Inline instead of Read: drop the leftover Read instructions; give the classifier its summaries inline | Fewer tool turns. A code comment measured 2× on grading | Code comment, not re-measured |
| 5 | Lower grading and quiz effort, or use haiku | Faster grades | Untested |
| 6 | A long-lived CLI process (`--input-format stream-json`) for a reading session | No cold start on follow-ups | Untested |
| 7 | Wiki chapters in parallel, per book, newest book first | A new book is grounded in minutes, not after the whole library | 23 chapters took 23 min (metrics) |

Before taking any of these on, **log turns, token use, slot-wait time and time to first token per call.** The metrics log can't currently tell a cold start from a tool turn.
