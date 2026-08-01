# EmphasisProbe

Runs the app's real emphasis decision over a real extracted book and prints what
it chose to shout about — without launching the app.

```sh
swiftc -O -o /tmp/emphasis \
  $(find Freeloader -name '*.swift' ! -name 'FreeloaderApp.swift' | tr '\n' ' ') \
  Tools/EmphasisProbe/main.swift

/tmp/emphasis TestPDFs/03-thermal-drift-academic.pdf census
/tmp/emphasis TestPDFs/03-thermal-drift-academic.pdf shape numeral
/tmp/emphasis TestPDFs/03-thermal-drift-academic.pdf grep "bootstrap"
/tmp/emphasis TestPDFs/03-thermal-drift-academic.pdf text "Table 5.1 sets the full model against four alternatives."
```

Unlike `ExtractProbe`, this one compiles the **whole app** (minus its `@main`),
because `Bionic.wordEmphases` reaches `EmphasisTunables` in `ColumnLayout.swift`
and `ReadingPalette` in `ReadingView.swift`, and those two files pull in the
rest. ~50s to build; the alternative is a mirror of the rule, and this map has
paid for one of those already (see below).

`text` is the mode that answers a question about a token shape without hunting
for a book that happens to contain one: it prints, per token, the frequency-table
`Resolution`, whether the word came out closed-class, the settled salience, the
bold-prefix length, and whether the word ended up highlighted whole.

## Why it exists

Ticket 26's method note: its own first measurement drove a *copy* of the emphasis
rule and reported `a` as the book's most-highlighted word. Only the real function
tells the truth about the real page — and it has to be the real function, because
this rule now depends on the book (keyness), the sentence (peak ratio) and the
frequency table's backoff chain all at once.

The one-letter trap is preserved here as a comment on `Token.isFull`, since any
future census will meet it again: ticket 04's flat prefix bolds the single letter
of `a` too, so "every significant character is bold" is not the same question as
"this word was chosen".

## What it does not do

Emphasis only. It never measures, lays out or draws, so it says nothing about
whether the bold run the renderer draws matches the frame the layout engine
measured — that agreement is `ChapterLayoutEngine`'s problem, guaranteed by
`BuiltParagraph.emphases` being the one decision site.
