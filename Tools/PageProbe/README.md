# PageProbe

Renders a band of the real reading column to a PNG, without launching the app.

`ExtractProbe` answers "what did the importer produce?". This answers the next
question — "what does the reader see?" — by running the actual `ChapterBuilder`
and `ChapterLayoutEngine` over a PDF and drawing every word at its laid-out
frame.

```sh
swiftc -O -o /tmp/pageprobe -parse-as-library \
  Freeloader/Import/PDFExtraction.swift Freeloader/Import/PDFFontScan.swift \
  Freeloader/Reading/ChapterBuilder.swift Freeloader/Reading/ColumnLayout.swift \
  Freeloader/Reading/PacingEngine.swift Freeloader/Reading/WordFeatures.swift \
  Freeloader/Reading/BookTermWeights.swift Freeloader/Reading/WordFrequencyTable.swift \
  Freeloader/Reading/ReadingMode.swift Tools/PageProbe/main.swift

/tmp/pageprobe TestPDFs/01-tidewater-literary.pdf 1 2450 /tmp/shot.png
#                  <pdf>                       <chapter> <top y> <out>
```

Two things it is NOT: it stubs `ReadingPalette` (the real one lives in
`ReadingView.swift`, which drags in the whole SwiftData view layer), so colours
are approximate; and it re-states `decorationView`'s drawing rather than calling
it, so a change to the chrome has to be made in both places or the probe stops
telling the truth. Everything upstream of that — extraction, block typing, the
built AttributedStrings, every frame — is the app's own code.

Why bother, when the app can show you the page: driving the UI needs an unlocked
screen and a re-import per change. This loop is free, instant, and diffable.
