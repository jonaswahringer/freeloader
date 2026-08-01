# Prototype: how loud a number is allowed to be

Type: prototype (HITL — it sits on a taste call the user already made once)
Status: open
Blocked by: —

## Question

Graduated from [ticket 48](48-citation-words-typed.md), which went looking for citation keys
stealing a sentence's ink, found they never had, and found numerals doing it instead.

Ticket 26 excludes numerals from the sentence competition — *"a page number or a figure
reference never spends one of a sentence's two highlights"* — and then bolds them whole
anyway, unconditionally (`full = chosen.contains(i) || isNumeral(ink)`,
`ChapterBuilder.swift:230`). So a numeral does not *spend* a highlight; it is granted one for
free, and the page ends up with one treatment carrying two meanings.

Measured across the four fixture books with `Tools/EmphasisProbe`, as a share of all
fully-bold ink:

| book | numerals | words | numerals as share of bold-whole ink |
|---|---|---|---|
| Thermal Drift (academic) | 503 | 560 | **47.3%** |
| The Kitchen Sink | 76 | 209 | 26.7% |
| Tidewater (literary) | 195 | 633 | 23.6% |
| The Ferrite Runtime | 104 | 573 | 15.4% |

The top forms in the academic book are `(3.2)`, `(3.6)`, `4.1`, `3.1`, `5.1` — table,
equation and section cross-references. `WordFeatureStore.normalize` strips the dot, so `3.1`
arrives as the numeral `31`. One real sentence carries six bold-whole tokens, four of them
numbers, while the highest-scoring word in it is not chosen:

> **Table 5.1** sets the full **model** against four alternatives, and the **correction**
> reduces the whole-array **RMSE** to **10.6** mK, a factor of **4.3**, using **equation**
> **(3.6)**.

(`correction` scores 0.845, the sentence's peak; `5.1`, `10.6`, `4.3` and `(3.6)` all score
0.150, the floor, and are bold whole regardless.)

## Why this is a decision and not a fix

Whole-bolding numerals is not an oversight — it is the user's own call, on the report that
`10,000` read as `10`. The reasoning is written down at `ChapterBuilder.swift:242`: a bionic
prefix anchors the eye on opening characters that predict the rest of the word, and digits
predict nothing. That argument is sound and this ticket does not want to reverse it.

The line the measurement suggests is between a **quantity** and a **label**. `10,000`,
`10.6 mK` and `579 d` are read as values, and the `10,000` argument applies to them in full.
`(3.6)`, `Table 5.1` and `Figure 7.1` are pointers — the reader is not meant to take in their
magnitude at all, which is why ticket 26 already vetoed them from the competition on exactly
that ground. Whether that distinction is worth drawing, and whether the reader can even see
it, is the question.

## Open decisions

1. **Whether to draw the line at all.** The alternative is to accept it: the page is honest,
   numbers are legible, and a reader may simply not read bold-whole as "the app thinks this
   matters". That can only be settled by looking at a page.
2. **How a cross-reference is recognised.** Candidates, cheapest first: a dotted form
   (`^\d+\.\d`), a parenthesised form (`(3.6)`), or the preceding token being one of the
   furniture words `LightWords` already lists for exactly this reason (`figure`, `table`,
   `section`, `chapter`, `page`, `equation`). The last is the only one that catches
   `Table 5.1` *and* leaves `5.1 mK` alone, and it needs no new lexicon.
3. **What a label gets instead.** Ticket 04's flat prefix (`(3` bold of `(3.6)`) reintroduces
   exactly the mis-anchoring the `10,000` report was about, on a token where it matters less.
   Nothing at all — a floor-length anchor — may read better. Measure before choosing.
4. **The extraction debris in the same census** — `3.1.`, `4.1.`, `(15`, `001,`, `00` are all
   bold whole today. Some of these are numerals that lost a bracket or gained a stop at the
   extraction boundary, so part of this may belong upstream in `PDFExtraction` rather than in
   emphasis. Check before treating them as an emphasis problem.
5. **How much of this is the corpus.** Every number above comes from four *synthetic* fixture
   books, and the alarming one is an instrumentation paper built to be numeral-dense. n=4, all
   generated. Whether a real trade book shows the same share is unmeasured, and the shelf no
   longer holds a real book to check against.

## Acceptance

A page, seen. The census gives the before/after number, but the question this ticket exists
to answer is whether a page of prose reads calmer with cross-references quieted — which
`Tools/EmphasisProbe` cannot say. Pair it with the numbers:

- share of bold-whole ink that is numerals, before and after, on all four books;
- no quantity loses its whole-bolding (`10,000`, `10.6`, `579` unchanged — the user's case is
  the regression test);
- token count and word count byte-identical (ticket 32's discipline).

Related: 26 (the numeral rule and its stated reason), 25 (the ink floors), 48 (the
measurement that found this), 04 (the flat prefix a demoted numeral would fall back to).
