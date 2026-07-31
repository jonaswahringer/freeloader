# HTMLProbe

Parses the deterministic, local AOSA fixture through the production HTML
importer. It checks volume grouping, same-host crawling, headings and each
declared block kind, then repeats the run from a direct article URL. Its final
step persists the plan into an in-memory `SWE` collection and verifies the
`SWE / AOSA / volume book` hierarchy plus duplicate rejection.

Run from the repository root:

```sh
swiftc -O -parse-as-library -o /tmp/html-probe \
  $(rg --files Freeloader -g '*.swift' | rg -v 'FreeloaderApp.swift$') \
  Tools/HTMLProbe/main.swift \
  && /tmp/html-probe Tools/HTMLFixtures/AOSA/index.html
```

The fixture is intentionally local. Tests should never require the public AOSA
site to be reachable or stable.

For a deliberate live-site smoke test, reuse the compiled probe:

```sh
/tmp/html-probe --live https://aosabook.org/en/
```
