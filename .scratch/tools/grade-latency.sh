#!/bin/zsh
# Measures the "Check me" grading call (RetentionController.grade) under
# variants of routing and grounding shape. Reproduces the real prompt:
# ContextAssembler.assemble(role: graderRole) + gradingQuestion(answer:).
#
# Usage: grade-latency.sh <variant> ; results appended to /tmp/grade-latency.tsv

set -e
WIKI="$HOME/Library/Application Support/Freeloader/Wiki/C8358DEF-81AF-49CA-BFF1-228EDBA4EC7A"
BIN=/opt/homebrew/bin/claude
OUT=/tmp/grade-latency.tsv

ROLE='You are Freeloader'"'"'s reading companion, checking in on a reader who just finished a section of the book — a friendly retention check, never a test to fail. Ground your judgment in the provided excerpt and the book'"'"'s background notes when any are listed; when they aren'"'"'t, the excerpt and your own reading are plenty. Never scold. Open the feedback by naming something the reader got right whenever anything is right. Be honest about gaps, but kindly — "worth a peek back at…", never "you failed to…". Keep the feedback to 2–4 sentences of plain prose: no markdown headings, no lists, no grades beyond the verdict.'

SCHEMA='{"type":"object","properties":{"verdict":{"type":"string","enum":["nailed","close","revisit"]},"feedback":{"type":"string"}},"required":["verdict","feedback"],"additionalProperties":false}'

# The reader's answer — a realistic "close" case for chapter 4 of the book.
ANSWER='You have to update all the variables at the same time, not one after
another, otherwise the later ones use the new values instead of the old ones.
And every simulation is initialize, observe, update.'

QUESTION=$(cat <<EOF
The reader just paused at the end of this section and was asked to say what stuck with them — the section's key idea in their own words. They wrote:

<answer>
$ANSWER
</answer>

Grade how well the answer captures the section's key idea, grounded in the excerpt above and the book's background notes (Read the current chapter's notes if any are listed; if none exist, the excerpt is enough). Verdicts: "nailed" — they captured the key idea; "close" — mostly there, with one nuance missing or fuzzy; "revisit" — the key idea didn't land this time. Then write the feedback: 2–4 sentences of plain prose in your encouraging voice.
EOF
)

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

# --- grounding shapes -------------------------------------------------------
listing() {
  print -r -- 'Background notes on this book are available as markdown files you can Read (relative paths, one summary/glossary/key-ideas trio per chapter, numbered by chapter). Read the ones relevant to the question — at minimum the current chapter'"'"'s — rather than guessing:'
  print -r -- ''
  ls "$WIKI/chapters" | sed 's|^|- chapters/|'
}

inlined() {
  print -r -- "Background notes on this chapter:"
  print -r -- '<notes>'
  cat "$WIKI/chapters/04-summary.md" "$WIKI/chapters/04-key-ideas.md" "$WIKI/chapters/04-glossary.md"
  print -r -- '</notes>'
}

run() { # run <label> <model> <effort> <grounding> <tools> <maxturns>
  local label=$1 model=$2 effort=$3 grounding=$4 tools=$5 turns=$6
  local prompt
  prompt="$HEAD

$($grounding)

$EXCERPT

$QUESTION"
  local args=(-p --output-format json --permission-mode dontAsk
              --max-turns $turns --model $model --effort $effort
              --setting-sources project --no-session-persistence
              --system-prompt "$ROLE" --json-schema "$SCHEMA")
  [[ $tools != none ]] && args+=(--allowedTools $tools)

  local start=$EPOCHREALTIME
  local json
  json=$(cd "$WIKI" && print -r -- "$prompt" | $BIN $args)
  local wall=$(( EPOCHREALTIME - start ))
  export L=$label M=$model E=$effort G=$grounding W=$wall
  print -r -- "$json" | python3 -c "
import json,sys,os
o=json.load(sys.stdin)
so=o.get('structured_output') or {}
print('\t'.join([os.environ['L'],os.environ['M']+'@'+os.environ['E'],os.environ['G'],
  '%.1f'%float(os.environ['W']),
  str(round(o.get('duration_ms',0)/1000,1)), str(o.get('num_turns')),
  '%.4f'%(o.get('total_cost_usd') or 0),
  str(o.get('usage',{}).get('input_tokens',0)+o.get('usage',{}).get('cache_creation_input_tokens',0)),
  so.get('verdict','?'), (so.get('feedback','') or '')[:400].replace('\n',' ')]))
" | tee -a $OUT
}

zmodload zsh/datetime
case $1 in
  A) run A sonnet high   listing Read 12 ;;   # exactly what ships today
  B) run B sonnet medium listing Read 12 ;;
  C) run C sonnet high   inlined none 1 ;;
  D) run D sonnet medium inlined none 1 ;;
  E) run E haiku  low    inlined none 1 ;;
  F) run F sonnet low    inlined none 1 ;;
  *) echo "usage: $0 A|B|C|D|E|F" ; exit 1 ;;
esac
