# Prototype: a GitHub repository on the shelf

Type: prototype (HITL)
Status: open
Blocked by: 50

## Question

The GitHub half of the user's 2026-07-30 ask: point the app at a repository and get a book.

Everything about what the fetched files *mean* — ordering, junk filtering, heading altitude,
front matter — is [ticket 50](50-markdown-import.md)'s and is settled before this starts. What
remains here is genuinely new to the app, and one fact makes it bigger than it looks: **there
is no network code anywhere in `Freeloader/`** — no `URLSession`, no fetch of any kind. The
Claude CLI is the only thing that talks to the world, and it talks on the app's behalf. Ticket
49 is charted as the first *outbound* door (opening a URL in a browser); this is the first
**inbound** one — the first time bytes from the internet enter the app's own process. The app
is unsandboxed, so nothing blocks it; but "first" means conventions get set here (error surface,
timeouts, where downloads land, what provenance is stored).

## What the codebase already decides for you

- **The drop target already catches URLs and throws these away.** `dropDestination(for:
  URL.self)` (`LibraryView.swift:809-812`) receives whatever is dragged — including an `https`
  URL dragged from a browser's address bar — and filters to `pathExtension == "pdf"`. The most
  Freeloader-shaped entry gesture may already be wired: drag the repo's URL onto the shelf.
  Whether a typed/pasted field is *also* needed is an open decision; a drop alone is
  undiscoverable (the map's menu-bar fog makes the same complaint about shortcuts).
- **Ticket 28's preparation card is the progress and failure surface.** A fetch is a stage
  before `reading` — network-long, not parse-long, so it is the one stage that *earns* real
  progress reporting, and failures degrade the card in place (ticket 28's pattern), never an
  alert. Offline, 404, private repo, rate-limited: each needs a sentence, not a code.
- **`sourceFileName` is the only provenance the shelf keeps** (`Models.swift:12`), and for a
  repo it should not lie by holding a zipball's temp name. What a repo-born book stores —
  URL, ref, fetch date — is this ticket's schema decision, and it is what the map's
  keep-in-sync fog would eventually stand on. Store enough to *identify*, without promising
  sync this ticket doesn't build.
- **Spawning binaries is house practice, but don't reach for it here.** `ClaudeService` spawns
  the `claude` CLI it hunts down explicitly; a `git clone` would need the same hunt for a
  binary that may not exist (Command Line Tools are not a given) and pulls the whole repo
  history for files ticket 50 will mostly discard. GitHub's zipball endpoint
  (`codeload.github.com/<owner>/<repo>/zip/refs/heads/<branch>`) is one unauthenticated HTTPS
  GET for a public repo, and `Archive`-family unzipping is in the OS. The clone path buys
  nothing this ticket needs.
- **iPad note.** Reading is both-platform, `URLSession` is both-platform — unlike every Claude
  feature, nothing forces this to be macOS-only. But the drag-a-URL gesture and the temp-file
  story differ on iPadOS; if the first cut is macOS-only, say so in the ticket's resolution
  rather than letting it be discovered.

## Open decisions

1. **Fetch mechanism.** Zipball GET (recommended above: no dependency, no auth for public, one
   request) vs `git clone` vs the contents API (many requests, rate limits at 60/hr
   unauthenticated — wrong shape). Whichever wins, the download lands in a temp dir, ticket
   50's folder path runs against it, and the temp dir is deleted — matching the PDF path's
   property that the source is unreachable after import.
2. **Public only, or auth now.** A personal access token means storage (Keychain), a settings
   surface the app doesn't have (the map already carries that fog), and a second failure
   vocabulary. Public-only first is defensible and small; auth should probably be *declared*
   fog rather than half-built.
3. **The entry gesture.** Drop-a-URL (wiring exists), paste into the import card, a field in
   the empty-shelf state, or several. Also: what non-GitHub URLs do — reject with a sentence,
   or generalize to "any URL ending in .md / any zipball"? Scope says GitHub; the error copy
   has to say so too.
4. **Which ref.** Default branch HEAD is the obvious answer. Honouring a pasted deep link
   (`/tree/<branch>`, a tag, a release) is cheap in the URL parse and should probably work
   rather than surprise.
5. **Which part of the tree.** Ticket 50 owns junk filtering, but repos add conventions worth
   honouring before the generic rule: `docs/`, `SUMMARY.md`, `mkdocs.yml` naming an explicit
   book. Decide whether repo-convention detection lives here or in 50; it must not live in
   both.
6. **Size honesty.** A repo can be 2GB of assets around 40 markdown files. The zipball is
   all-or-nothing; is there a size guard, and what does the card say when it trips?

## Acceptance

The human: drag (or paste) the URL of a real public markdown book — *progit2* and *The Rust
Programming Language* book are both public repos of numbered-chapter markdown — onto the shelf,
watch the card fetch and prepare, and read it: wiki generated, searchable, check-ins firing.
Then, with Wi-Fi off, try again and get a card that says something a person would say.

Skills: `/prototype`, `/frontend-design` (per the map's Notes).

Related: 50 (everything about meaning — blocking), 28 (the card, its stages and its in-place
failures), 24 (repo books always take the generated cover), 49 (the outbound twin of this
inbound door), 30 (the escalate-on-evidence discipline if fetch ever needs a budget), and the
map's keep-in-sync fog (what the provenance stored here is for).
