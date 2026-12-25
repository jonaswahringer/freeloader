# TypeScript packages

The parts of the next Freeloader that both apps share. The apps are in
[`apps/boox`](../apps/boox/README.md) and, as a test, [`apps/mac`](../apps/mac/README.md). Why they look like this
is in [docs/system/redesign.md](../docs/system/redesign.md).

| Package | What it does | Runs in |
| --- | --- | --- |
| [`core`](core) | [Book format v1](../docs/book-format-v1.md), Markdown, HTML and PDF import, the relay's protocol | Any JavaScript engine: no Node, no browser |
| [`pdf-mupdf`](pdf-mupdf) | Gives the core MuPDF as its PDF engine | Node. The Boox has [its own](../apps/boox/modules/mupdf), and so does [the Mac app](../apps/mac/modules/pdf-engine) |
| [`reader`](reader) | Pages, reading position and tap zones, for any screen | Any JavaScript engine |
| [`relay`](relay) | Answers AI questions through `claude -p` | Node, on the machine with the Claude login |
| [`fidelity`](fidelity) | Scores PDF import against reviewed output | Node, for development |

## Use

Needs Node 22.18 or later. There is no build step: Node runs the TypeScript files.

```sh
npm install
npm run check    # types, tests and score
npm run score    # each test PDF, with every mismatch
npm run relay    # http://127.0.0.1:4817
npm run convert -- book.pdf   # writes book.json next to it
npm run schema   # after a change to the book format
```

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
font, size and position, plus the boxes of pictures and lines. All decisions about
structure stay in the core.

### Known limits of PDF import

The four test PDFs match in full. They share one generator, though, so that is
not a promise for every PDF. A 500-page textbook made with LaTeX, Sayama's
*Introduction to the Modeling and Analysis of Complex Systems*, showed more faults.
Those are fixed, with tests. Three other public PDFs were tried by eye. These gaps remain:

- Figures aren't kept, only their captions. The book format has no pictures yet.
- Formulas typeset by LaTeX, with fractions and roots, fall apart into short lines.
- Headings in the body's size and weight aren't seen as headings.
- Tables that span both columns of a two-column page are split.
- A figure whose caption stands above it keeps the text drawn inside it.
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
- **Billing:** it uses the Claude login of the account it runs under, and removes API
  keys from the environment so that nothing is billed to the API.
- **Privacy:** it logs priority, model, outcome and time, never the question.
