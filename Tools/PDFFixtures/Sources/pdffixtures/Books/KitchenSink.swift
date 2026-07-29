import CoreGraphics
import Foundation

// The specimen sheet: short, and every block type appears with a label saying
// what it is. When something looks wrong in a reader, this is the file you open
// first, because each page tells you what it was supposed to look like.

enum KitchenSink {
    static let doc = Doc(
        title: "The Kitchen Sink",
        author: "Freeloader Fixtures",
        subtitle: "A specimen book of every element, labelled",
        fileName: "04-kitchen-sink-specimen",
        theme: .fieldGuide,
        coverArt: .plate(seed: 90210, mood: .forest),
        chapters: [typeSpecimens, figures, apparatus, awkward]
    )

    // MARK: - 1

    private static let typeSpecimens = Chapter(
        title: "Chapter One: Type Specimens",
        runningTitle: "Type Specimens",
        blocks: [
            .epigraph("Every specimen book is an argument about what matters. This one argues for the paragraph.",
                      attribution: "the compositor, unsigned"),
            .paragraph("""
            This is a body paragraph opening with a three-line drop cap. It is set in the \
            field-guide theme: Charter at eleven point, justified, hyphenated, with a first-line \
            indent on every paragraph after the first. Read a few lines and you have seen the \
            book's default voice -- everything that follows is a departure from it, and every \
            departure is labelled.[^Footnotes are numbered continuously through the document and \
            are set at the foot of the column that referenced them, not gathered at the back.]
            """, dropCap: true),
            .paragraph("""
            The second paragraph carries the indent that marks a new paragraph rather than a new \
            section. Inline, the markup runs to four kinds: *italic for emphasis and for titles*, \
            **bold for the word you would say louder**, ***both together where a designer has lost \
            an argument***, and `monospace for identifiers` such as `ReadingPosition.wordOffset`. \
            Superscripts and subscripts ride the same line: 10^{-6} m, CO_{2}, T_{max}.
            """),
            .heading(level: 1, text: "A level-one section heading"),
            .paragraph("""
            A level-one heading is the largest tier below the chapter opener, and the paragraph \
            immediately after it runs full out with no indent -- the heading has already done the \
            work the indent would do. Headings are the structure a reader navigates by, so they \
            are set well clear of the body size and never left stranded alone at the foot of a \
            column.
            """, indent: false),
            .heading(level: 2, text: "A level-two sub-heading"),
            .paragraph("""
            Level two sits a step down: still bold, still clearly above the body size, but no \
            longer announcing itself across the page. Sub-headings of this tier are where most \
            technical prose actually lives.
            """, indent: false),
            .heading(level: 3, text: "A level-three run-in heading"),
            .paragraph("""
            Level three is deliberately marginal -- bold italic at barely more than body size. It \
            is here because a heading tier that a font-size heuristic can only just detect is \
            exactly the case worth having in a test file.
            """, indent: false),
            .quote("""
            A block quotation is set at a smaller size, indented on both sides, with a rule down \
            its left edge. It is not a paragraph that happens to be indented: it is someone else \
            talking, and the page should say so before the reader has parsed a word of it.
            """, attribution: "Hilde Marchetti, *Notes on the Page*, 1974"),
            .paragraph("""
            After a quotation the body resumes without ceremony. What follows is a bulleted list, \
            then a numbered one; both keep their markers in the margin and hang their text off a \
            common indent, so a run-on line does not slide back under the bullet.
            """),
            .bullets([
                "A bullet item, short.",
                "A longer bullet item, long enough to wrap onto a second line and demonstrate that the hanging indent holds, which is the only interesting thing a list does typographically.",
                "A third item carrying `inline code` and a footnote.[^List items can carry footnotes like any other body text.]",
            ]),
            .numbered([
                "Numbered items are for sequences: do this first.",
                "Then this. The number sits in the margin at the same indent the bullet used.",
                "Then stop, and check the result before continuing.",
            ]),
            .definitions([
                ("Definition list", "A term set bold, followed by its meaning on the same line, with subsequent lines indented under it."),
                ("Hanging indent", "The shape that makes a definition scannable: the term protrudes, the meaning is set back."),
                ("Folio", "The page number in the running head -- top right on every page of this book, with the chapter to its left."),
            ]),
            .verse([
                "Verse keeps its line breaks exactly as written,",
                "    including the indented ones,",
                "and never reflows to fill the measure.",
                "    -- which is the whole point of setting it as verse.",
            ]),
            .rule,
            .paragraph("""
            An ornament breaks a chapter into parts without giving the part a name. Below it, the \
            text carries on at the same level as before.
            """, indent: false),
            .callout(label: "Note", body: """
            A callout is a card: tinted background, accent rule down its left edge, an uppercased \
            label, and body text a shade smaller than the surrounding page. Manuals use them for \
            warnings; field guides use them for the thing you would otherwise learn the hard way.
            """),
        ])

    // MARK: - 2

    private static let figures = Chapter(
        title: "Chapter Two: Figures and Diagrams",
        runningTitle: "Figures and Diagrams",
        blocks: [
            .paragraph("""
            Two kinds of picture appear in this book, and they behave differently under the hood. \
            Diagrams are drawn as vectors straight onto the page, so their labels remain real, \
            selectable text. Plates are raster images, generated pixel by pixel and embedded -- \
            which is what puts an actual image in the file for a reader to find.
            """, indent: false),
            .figure(.plate(seed: 4471, mood: .dusk), number: "Plate 1",
                    caption: "A raster plate: procedural, seeded, and identical on every run. Captions sit centred beneath the image at caption size."),
            .figure(.flow(steps: ["Open the file", "Extract the text layer", "Strip running heads",
                                  "Detect headings", "Emit typed blocks"],
                          branches: [1: "No text layer: stop and report a scanned document"]),
                    number: "Figure 2.1",
                    caption: "A flow diagram with one branch. Terminal steps are drawn as pills; the branch hangs off to the right on a dashed arrow."),
            .figure(.barChart(title: "Pages by element type", unit: "count",
                              values: [("Prose", 41), ("Figures", 18), ("Tables", 9),
                                       ("Code", 14), ("Verse", 3)]),
                    number: "Figure 2.2",
                    caption: "A single-series bar chart. One colour, values on the caps, gridlines kept recessive behind the bars."),
            .figure(.lineChart(title: "Import time by document length",
                               xLabels: ["10k", "25k", "50k", "75k", "100k", "150k", "200k", "250k"],
                               series: [("Extraction", [0.4, 0.9, 1.7, 2.4, 3.1, 4.6, 6.2, 7.7]),
                                        ("Structuring", [0.2, 0.4, 0.8, 1.1, 1.5, 2.2, 3.0, 3.8])]),
                    number: "Figure 2.3",
                    caption: "Two series, each named by a legend swatch and again at the end of its own line, so identity never rests on colour alone."),
            .figure(.scatter(title: "Heading size against detection rate", xLabel: "Size ratio to body text",
                             yLabel: "Detected (%)",
                             points: [(1.05, 12), (1.08, 18), (1.12, 26), (1.15, 33), (1.18, 41),
                                      (1.21, 55), (1.24, 62), (1.27, 71), (1.30, 74), (1.33, 82),
                                      (1.36, 85), (1.40, 91), (1.44, 93), (1.48, 96), (1.52, 97),
                                      (1.20, 48), (1.28, 58), (1.35, 79), (1.10, 29), (1.42, 88)],
                             fit: true),
                    number: "Figure 2.4",
                    caption: "A scatter with a least-squares fit. Markers carry a surface ring so overlapping points stay countable."),
            .figure(.pie(title: "Where import time goes",
                         slices: [("Text extraction", 46), ("Structuring", 27),
                                  ("Font scan", 17), ("Persistence", 10)]),
                    number: "Figure 2.5",
                    caption: "A four-slice pie, labelled directly around the rim with percentages, separated by gaps in the surface colour rather than by strokes."),
            .figure(.heatmap(title: "Detection accuracy by theme and tier",
                             rowLabels: ["Chapter", "Level 1", "Level 2", "Level 3"],
                             colLabels: ["Literary", "Technical", "Academic", "Guide"],
                             values: [[99, 98, 97, 99], [96, 94, 91, 95],
                                      [88, 90, 79, 86], [54, 61, 38, 49]]),
                    number: "Figure 2.6",
                    caption: "A heatmap on a single-hue ramp, light to dark, with a key beneath it. The level-three row is where every theme struggles."),
            .figure(.sequence(actors: ["Reader", "Importer", "Extractor", "Store"],
                              messages: [(0, 1, "import(url)"), (1, 2, "extract()"),
                                         (2, 2, "strip furniture"), (2, 1, "lines"),
                                         (1, 1, "structure()"), (1, 3, "save(book)"),
                                         (3, 0, "ready")]),
                    number: "Figure 2.7",
                    caption: "A sequence diagram. Lifelines run dashed beneath each actor; a message to and from the same actor is drawn as a loop."),
            .figure(.stateMachine(states: ["Idle", "Reading", "Paused", "Held"],
                                  transitions: [(0, 1, "play"), (1, 2, "scroll"), (2, 1, "play"),
                                                (1, 3, "section end"), (3, 1, "nudge"), (1, 1, "word")]),
                    number: "Figure 2.8",
                    caption: "A state machine laid out on a circle, with the initial state ringed in the accent colour and a self-transition drawn as a small loop."),
            .figure(.layers(rows: [["Reading view", "Notes", "Discussion"],
                                   ["Chapter layout engine", "Pacing engine"],
                                   ["Content blocks"],
                                   ["PDF extraction"]],
                            caption: "top to bottom: interface down to import"),
                    number: "Figure 2.9",
                    caption: "A layer diagram: rows of boxes shaded progressively darker with depth."),
            .figure(.timeline(events: [("Day 1", "Import pipeline lands, heuristics only"),
                                       ("Day 4", "Typed content blocks replace the flat text blob"),
                                       ("Day 9", "Windowed rendering; scroll stops dropping frames"),
                                       ("Day 14", "Running heads and footnotes appear in fixtures")]),
                    number: "Figure 2.10",
                    caption: "A vertical timeline: dates in the margin, events hanging off a spine."),
            .figure(.venn(left: "Detected by font size", right: "Detected by position",
                          overlap: "Both"),
                    number: "Figure 2.11",
                    caption: "Two overlapping sets, filled at low opacity so the intersection reads without a third colour."),
            .figure(.micrograph(seed: 8802), number: "Plate 2",
                    caption: "A greyscale micrograph plate with a vector scale bar drawn over it, so the bar stays crisp at any zoom."),
        ])

    // MARK: - 3

    private static let apparatus = Chapter(
        title: "Chapter Three: Code, Tables and Numbers",
        runningTitle: "Code, Tables and Numbers",
        blocks: [
            .paragraph("""
            Code is never reflowed. Lines are set verbatim in a monospaced face on a tinted panel, \
            the language named quietly in the top right, and the whole listing shrinks a step at a \
            time until its widest line fits the measure. A listing longer than the column breaks \
            across pages rather than overflowing.
            """, indent: false),
            .code("""
            struct ExtractedLine {
                var text: String
                var size: CGFloat
                var bold: Bool
                var mono: Bool
                var italic: Bool
                var page: Int
            }
            """, language: "swift", caption: "Listing 3.1 - One line of a PDF, with the font facts the structurer needs."),
            .code("""
            def median_line_length(lines, minimum=15):
                lengths = sorted(len(l.text) for l in lines if len(l.text) > minimum)
                if not lengths:
                    return 60
                return lengths[len(lengths) // 2]
            """, language: "python", caption: "Listing 3.2 - Paragraph-break detection starts from the median line length."),
            .code("""
            SELECT chapter_id, COUNT(*) AS blocks, SUM(word_count) AS words
              FROM content_block
             WHERE kind IN ('paragraph', 'quote', 'code')
             GROUP BY chapter_id
             HAVING SUM(word_count) > 80
             ORDER BY words DESC;
            """, language: "sql", caption: "Listing 3.3 - Sections shorter than eighty words never raise a check-in."),
            .paragraph("""
            Tables are drawn rather than typeset: measured columns, a rule under the header, hairlines \
            between rows, and the header repeated whenever a table breaks onto a new column or page. \
            Numeric columns align right, labels align left.
            """),
            .table(Table(number: "Table 3.1",
                         caption: "Extraction timings for four real books, measured on an M-series laptop",
                         headers: ["Title", "Words", "Pages", "Extract (s)", "Structure (s)"],
                         rows: [["Tidewater", "99,410", "312", "2.9", "1.1"],
                                ["The Ferrite Runtime", "144,880", "408", "4.1", "1.8"],
                                ["Thermal Drift", "51,220", "144", "1.6", "0.7"],
                                ["Kitchen Sink", "227,015", "690", "6.8", "3.0"]],
                         alignments: [.left, .right, .right, .right, .right])),
            .paragraph("""
            Display equations are centred on their own line and numbered at the right margin. They \
            are set from the same inline markup as the prose, so subscripts and superscripts behave \
            the way they do mid-sentence.
            """),
            .formula("WPM_{effective} = WPM_{nominal} \u{00D7} (1 - \u{03B4}_{difficulty}) \u{2212} p_{heading}",
                     number: "(3.1)"),
            .formula("t_{retry} = t_{0} \u{00D7} 2^{n} + U(0, 250 ms)", number: "(3.2)"),
            .callout(label: "Warning", body: """
            The second equation is the one people get wrong: the jitter term is added *after* the \
            exponential, not multiplied into it. Multiplying gives you a thundering herd with extra \
            steps.
            """),
            .table(Table(number: "Table 3.2", caption: "Content block kinds and what produces them",
                         headers: ["Kind", "Detected from", "Reflowed"],
                         rows: [["paragraph", "default", "yes"],
                                ["bulletList", "leading marker glyph", "per item"],
                                ["numberedList", "leading ordinal", "per item"],
                                ["box", "font offset or label word", "yes"],
                                ["quote", "indent plus italic run", "yes"],
                                ["code", "monospaced run", "no"],
                                ["caption", "not yet detected", "-"],
                                ["table", "not yet detected", "-"]],
                         alignments: [.left, .left, .left])),
        ])

    // MARK: - 4

    private static let awkward = Chapter(
        title: "Chapter Four: Awkward Cases",
        runningTitle: "Awkward Cases",
        blocks: [
            .paragraph("""
            The last chapter is the one that breaks things. Everything here is deliberate: long \
            words that force hyphenation, footnotes stacked densely enough to eat the foot of the \
            column, a table with more columns than it should have, and a code listing with lines \
            too long for the measure.
            """, indent: false),
            .heading(level: 1, text: "Hyphenation and long words"),
            .paragraph("""
            Justified setting with hyphenation turned on will break words across lines, which is \
            precisely the case a text extractor has to repair: counterrevolutionary, \
            electroencephalographically, deinstitutionalisation, and the perennial \
            antidisestablishmentarianism all sit in this paragraph specifically so that at least \
            one of them lands at a line ending and comes out of the file with a hyphen in the \
            middle of it.[^A reader that does not rejoin hyphenated words will show the seam, and \
            a word-frequency table built from the text will count both halves as words.]
            """, indent: false),
            .heading(level: 2, text: "Characters beyond the alphabet"),
            .paragraph("""
            Text is not only ASCII: Grüße aus Köln, naïve façade, Æthelred, Ångström, œuvre, \
            piñata. Mathematics brings its own: \u{03B1} \u{03B2} \u{03B3} \u{0394} \u{03BB} \u{03C3} \u{03BC} \u{03C9}, \
            \u{2211} \u{222B} \u{221A} \u{2202}, and the comparisons \u{2264} \u{2265} \u{2260} \u{2248}. \
            Typography adds the quotation marks, the dashes -- en and em --- and the ellipsis...
            """),
            .paragraph("""
            Footnote density is its own layout problem.[^The first of four in this paragraph.] Each \
            marker pulls its note down to the foot of the column,[^The second. Notes are measured \
            before the paragraph is placed, so the text above them never overruns.] which shrinks \
            the space the paragraph itself has to fit into,[^The third, deliberately a long one: \
            the renderer fits the text, discovers which notes that fitted text has dragged onto the \
            page, re-measures the space left over, and fits again -- up to four times, which is \
            more than any real page needs.] and so the fit has to be found by iteration rather than \
            in one pass.[^And the fourth.]
            """),
            .heading(level: 1, text: "Wide tables and long code lines"),
            .table(Table(number: "Table 4.1",
                         caption: "Seven columns on a narrow measure: every column shrinks to fit",
                         headers: ["Run", "Pages", "Words", "Figures", "Notes", "Time (s)", "KB"],
                         rows: [["1", "18", "4,812", "8", "15", "2.9", "612"],
                                ["2", "22", "5,140", "11", "18", "3.4", "744"],
                                ["3", "17", "4,003", "6", "12", "2.6", "498"],
                                ["4", "31", "7,225", "14", "24", "4.8", "1,020"]],
                         alignments: [.left, .right, .right, .right, .right, .right, .right])),
            .code("""
            let restored = ReadingPosition(chapterIndex: chapter, sectionIndex: section, wordOffset: offset, updatedAt: .now)
            if let existing = try context.fetch(FetchDescriptor<ReadingPosition>(predicate: #Predicate { $0.book?.id == book.id })).first {
                existing.apply(restored)   // one long line, deliberately past the measure
            }
            """, language: "swift", caption: "Listing 4.1 - Lines past the measure shrink the whole listing a step at a time."),
            .code("""
            fn main() {
                let mut depth = 0;
                loop {
                    if depth > 6 {
                        break;
                    } else {
                        for _ in 0..depth {
                            print!("  ");            // deep indentation, preserved verbatim
                        }
                        println!("level {}", depth);
                        depth += 1;
                    }
                }
            }
            """, language: "rust", caption: "Listing 4.2 - Indentation is never trimmed."),
            .space(6),
            .heading(level: 2, text: "A heading with almost nothing after it"),
            .paragraph("One line.", indent: false),
            .pageBreak,
            .heading(level: 1, text: "After a hard page break"),
            .paragraph("""
            The block before this one asked for a page break, so the chapter continues on a fresh \
            page with its running head intact -- chapter on the left, folio on the right, on every \
            page but the title page, the contents, and the page a chapter opens on.[^Omitting the \
            head on chapter openings is a convention, and a useful one to test: a reader that \
            strips furniture by looking for repeated lines has to cope with the pages that lack it.]
            """, indent: false),
            .quote("""
            A test file is not finished when it contains one of everything. It is finished when it \
            contains the thing that broke last time.
            """, attribution: "a maintainer, after the fact"),
        ])
}
