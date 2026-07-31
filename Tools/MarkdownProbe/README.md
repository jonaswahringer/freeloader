# MarkdownProbe

Parses the deterministic Markdown fixture through the app's real importer and
fails if chapter order or typed blocks drift.

Run from the repository root:

```sh
swiftc -O -parse-as-library -o /tmp/markdown-probe \
  $(rg --files Freeloader -g '*.swift' | rg -v 'FreeloaderApp.swift$') \
  Tools/MarkdownProbe/main.swift \
  && /tmp/markdown-probe Tools/MarkdownFixtures/DeclarativeBook
```

The full source list is deliberate. `MarkdownImporter` shares the production
`StructuredBook` and persistence boundary, so the probe should fail when that
boundary stops compiling rather than testing a local copy of the parser.
