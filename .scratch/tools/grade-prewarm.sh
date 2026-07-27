#!/bin/zsh
# Variant G: two-phase grading.
#
# Phase 1 fires at MODAL OPEN, while the reader is composing their answer
# (20-60s of dead time today). It does the expensive comprehension — read the
# section, decide what the key idea is and what a good answer must contain —
# and persists the session.
#
# Phase 2 fires at "Check me": --resume that session carrying ONLY the reader's
# answer. The prefix is already processed and server-side cached, and the
# comprehension is already done, so this is a short comparison call.
#
# Only phase 2's wall time is latency the reader feels.

set -e
zmodload zsh/datetime
WIKI="$HOME/Library/Application Support/Freeloader/Wiki/C8358DEF-81AF-49CA-BFF1-228EDBA4EC7A"
BIN=/opt/homebrew/bin/claude
OUT=/tmp/grade-latency.tsv

ROLE='You are Freeloader'"'"'s reading companion, checking in on a reader who just finished a section of the book — a friendly retention check, never a test to fail. Ground your judgment in the provided excerpt and the book'"'"'s background notes when any are listed; when they aren'"'"'t, the excerpt and your own reading are plenty. Never scold. Open the feedback by naming something the reader got right whenever anything is right. Be honest about gaps, but kindly — "worth a peek back at…", never "you failed to…". Keep the feedback to 2–4 sentences of plain prose: no markdown headings, no lists, no grades beyond the verdict.'

SCHEMA='{"type":"object","properties":{"verdict":{"type":"string","enum":["nailed","close","revisit"]},"feedback":{"type":"string"}},"required":["verdict","feedback"],"additionalProperties":false}'

ANSWER='You have to update all the variables at the same time, not one after
another, otherwise the later ones use the new values instead of the old ones.
And every simulation is initialize, observe, update.'

HEAD='You are helping a reader inside the book “Introduction to the Modeling and Analysis of Complex Systems” by Hiroki Sayama.

They are currently in chapter 5, “Discrete-Time Models I: Modeling”.'

EXCERPT=$(cat <<'EOF'
The passage around the reader's position:
<excerpt>
A typical mistake in simulating multi-variable models is to update the
variables sequentially, so that the second update already sees the new value
of the first. The state of the system at time t+1 must be computed entirely
from the state at time t, and only then assigned. Every simulation we write
has the same three parts: Initialize, Observe, Update. Phase space plots put
one variable against another and often reveal structure — an orbit, a limit
cycle — that the individual time series hide.
</excerpt>
EOF
)

NOTES="Background notes on this chapter:
<notes>
$(cat "$WIKI/chapters/04-summary.md" "$WIKI/chapters/04-key-ideas.md" "$WIKI/chapters/04-glossary.md")
</notes>"

# ---- Phase 1: fires at modal open, overlapped with the reader composing ----
PREP="$HEAD

$NOTES

$EXCERPT

The reader has just finished this section and is being asked what stuck with them. Before they answer, prepare to grade: identify the section's single key idea, and list the specific points a good answer would have to capture. Keep it to a short internal note — the reader never sees this."

SID=$(uuidgen | tr 'A-Z' 'a-z')
p1_start=$EPOCHREALTIME
(cd "$WIKI" && $BIN -p --output-format json --permission-mode dontAsk --max-turns 1 \
  --model sonnet --effort high --setting-sources project \
  --session-id "$SID" --system-prompt "$ROLE" <<< "$PREP") > /tmp/prep.json
p1=$(( EPOCHREALTIME - p1_start ))

# ---- Phase 2: fires when the reader presses "Check me" ----
GRADE="The reader wrote:

<answer>
$ANSWER
</answer>

Grade how well this captures the section's key idea you identified. Verdicts: \"nailed\" — they captured the key idea; \"close\" — mostly there, with one nuance missing or fuzzy; \"revisit\" — the key idea didn't land this time. Then write the feedback: 2–4 sentences of plain prose in your encouraging voice."

p2_start=$EPOCHREALTIME
json=$(cd "$WIKI" && $BIN -p --output-format json --permission-mode dontAsk --max-turns 1 \
  --model sonnet --effort high --setting-sources project \
  --resume "$SID" --json-schema "$SCHEMA" <<< "$GRADE")
p2=$(( EPOCHREALTIME - p2_start ))

export P1=$p1 P2=$p2
print -r -- "$json" | python3 -c "
import json,sys,os
o=json.load(sys.stdin)
so=o.get('structured_output') or {}
print('\t'.join(['G','sonnet@high','2-phase','%.1f'%float(os.environ['P2']),
  str(round(o.get('duration_ms',0)/1000,1)), str(o.get('num_turns')),
  '%.4f'%(o.get('total_cost_usd') or 0),
  'phase1=%.1fs'%float(os.environ['P1']),
  so.get('verdict','?'), (so.get('feedback','') or '')[:300].replace('\n',' ')]))
" | tee -a $OUT
