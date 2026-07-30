# ExtractProbe

Runs the app's real extraction pipeline over a PDF and prints what it produced,
without launching the app.

```sh
swiftc -O -o /tmp/probe \
  Freeloader/Import/PDFExtraction.swift \
  Freeloader/Import/PDFFontScan.swift \
  Tools/ExtractProbe/main.swift

/tmp/probe TestPDFs/03-thermal-drift-academic.pdf structure   # chapters + sections + block kinds
/tmp/probe TestPDFs/03-thermal-drift-academic.pdf full        # ...and every block's text
/tmp/probe TestPDFs/03-thermal-drift-academic.pdf lines       # raw lines with page, column, box, style
```

`PDFExtraction.swift` deliberately depends on nothing but Foundation and PDFKit, which
is what makes this possible — keep it that way.

Why bother, when the app can import a PDF: importing runs background wiki generation
(roughly $0.10–0.16 per chapter) and needs an unlocked screen to drive. This loop is
free, instant, and diffable — which is how the fixture books earn their keep as
regression tests.
