# TypeScript packages

The parts of the next Freeloader that both apps share. The apps are in
[`apps/boox`](../apps/boox/README.md) and, as a test, [`apps/mac`](../apps/mac/README.md). Why they look like this
is in [docs/system/redesign.md](../docs/system/redesign.md).

| Package | What it does | Runs in |
| --- | --- | --- |
| [`core`](core) | [Book format v2](../docs/book-format.md), Markdown, HTML and PDF import, the relay's protocol | Any JavaScript engine: no Bun, no Node, no browser |
| [`pdf-mupdf`](pdf-mupdf) | Gives the core MuPDF as its PDF engine | Bun. The apps reach the same library through native modules: [Boox](../apps/boox/modules/mupdf), [Mac](../apps/mac/modules/pdf-engine) |
| [`reader`](reader) | Pages, reading position and tap zones, for any screen | Any JavaScript engine |
| [`relay`](relay) | Answers AI questions through `claude -p` | Bun, on the machine with the Claude login |
| [`fidelity`](fidelity) | Scores PDF import against reviewed output | Bun, for development |

## Use

Needs [Bun](https://bun.sh) 1.4.2 or later. There is no build step: Bun runs the TypeScript files.
Run these in the repository's root:

```sh
bun install
bun run check    # types, tests and score
bun run score    # each test PDF, with every mismatch
bun run relay    # http://127.0.0.1:4817
bun run convert ~/book.pdf    # writes book.json next to it
bun run schema   # after a change to the book format
```

### Tests

`bun run check` is the one command for everything. `bun test packages/relay` runs one part, and
`bun test --coverage` shows what the tests reach.

Some tests make up books, pages and damaged files at random. They use fixed seeds, so every
run is the same, and a failure names its seed. `SEEDS=5000 bun test packages/core` and
`DAMAGED_PDFS=200 bun test packages/pdf-mupdf` search longer than usual. The relay's tests use a made-up `claude` and no network.

### Where Bun runs, and where not

Bun installs the packages, and runs the scripts, the tests and the relay. **The apps don't
contain Bun:** they run on Hermes, React Native's JavaScript engine. So shared code uses
neither Bun's own functions nor Node's.

`bunfig.toml` gives every package its own dependencies, so that the Mac app and the Boox app can
use different versions of React, React Native and Expo.

**Node is still needed to build the apps**, version 22.18 or later. Nothing else needs it.

| Step | Why | Checked |
| --- | --- | --- |
| `pod install` for the Mac app | Expo's script calls `node` by name. Bun can stand in for it, but under that name it drops the first argument after `--eval`, and Expo's search for native modules fails | Failed with Bun 1.4.2, works with Node |
| Gradle for the Boox app | The build files Expo makes call `node` by name, one of them in the same way | Read in the files, not run: no Android tools here |

`import … from "node:fs"` in the code is no use of Node: Bun has these modules too. The tests
import `node:test`, which `bun test` runs.

## Import a book

```ts
import { importHtml, importMarkdownFile, importMarkdownFolder, importPdf } from "@freeloader/core";
import { mupdfEngine } from "@freeloader/pdf-mupdf";

const book = await importPdf(bytes, mupdfEngine, { name: "book.pdf" });
const notes = importMarkdownFile({ path: "notes.md", bytes });
```

The app reads files and fetches pages; the core only sees bytes. Failures are
`ImportError`s with a `code`: `empty`, `encoding`, `unreadable`, `password` or `no-text`.

**A new platform** needs an adapter for the port in
[`core/src/import/pdf/engine.ts`](core/src/import/pdf/engine.ts): text runs with
font, size and position, the boxes of pictures and lines, and a page drawn as an SVG. All
decisions about structure stay in the core.

### Figures and formulas from PDFs

They are kept as vector pictures, by rules and without AI. The core finds where a figure or
a formula is, asks MuPDF for the drawing commands of that page as an SVG, and keeps only
those inside the area. Lines and letters stay outlines, and photos stay the original ones.
Formulas inside a sentence stay text.

**Formulas as LaTeX.** [`formulaToLatex`](core/src/import/pdf/latex/index.ts) reads a formula that
was cut out. It knows the name, the size and the exact place of every sign from the file, and
follows the rules TeX sets formulas by, backwards. No picture is looked at and no model is asked.
It returns nothing when it doesn't know a sign, when ink is left over, or when the result would make
no sense. The importer doesn't use it yet: the [book format](../docs/book-format.md) has no place for
LaTeX. To get the formulas of a PDF, pass `onFormula` to `importPdf`. A formula with `isUnsure` may
lack a part, so its LaTeX can be right for less than what is printed.

Images in Markdown and HTML come from the text itself (`data:` addresses) or from files beside
it, which the app gives through `readFile`. Nothing is fetched from the web.

`bun run score-formulas <cases.json>` says how many formulas are proven. For each one, MathJax
typesets the LaTeX again, and the result has to have the same signs in the same styles, heights, sizes
and order as the page. What this proof can't notice is listed in
[`judge.ts`](fidelity/src/formulas/judge.ts). `--write` makes the cases from a folder of PDFs.

### Known limits of PDF import

The four test PDFs match in full. They share one generator, though, so that is
not a promise for every PDF. A 500-page textbook made with LaTeX, Sayama's
*Introduction to the Modeling and Analysis of Complex Systems*, showed more faults.
Those are fixed, with tests. Three other public PDFs were tried by eye. These gaps remain:

- An empty line of code at a page break is lost, and a figure in the middle of a listing splits it.
- A drawing without a caption isn't kept. Neither is one on another page than its caption.
- Formulas can't be copied or searched as formulas: beside the picture there is only the
  text of its letters. Those inside a sentence lose fractions and roots.
- Headings in the body's size and weight aren't seen as headings.
- Tables that span both columns of a two-column page are split.
- A figure whose caption stands above it isn't kept, and the text drawn inside it stays.
- Books without gaps, indents or short last lines can lose a paragraph break at a page end.

## Relay

`POST /ask` takes an [`AskRequest`](core/src/ai/protocol.ts) and streams `AskEvent`s
as server-sent events. `GET /health` says whether Claude is installed and how busy it is.

- **Cancel:** closing the connection kills the process and everything it started.
- **Queue:** two questions run at once. Readers' questions go ahead of background
  work, and background work never takes the last place.
- **Reach:** it listens on `127.0.0.1` only and has no login. Whatever makes it
  reachable from other devices has to control who gets in. That name also has to be
  listed in `FREELOADER_RELAY_HOSTS`.
- **Web pages** from elsewhere are refused by the `Origin` and `Host` their browser sends.
- **Stopping it** with Ctrl-C, SIGTERM or by closing the terminal ends its Claude processes too.
- **Billing:** it uses the Claude login of the account it runs under, and removes API
  keys from the environment so that nothing is billed to the API.
- **Privacy:** it logs priority, model, outcome and time, never the question.
