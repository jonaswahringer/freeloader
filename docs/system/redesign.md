# Redesign: one TypeScript app for Mac and Boox

*Draft 1, 2026-11-17; brought up to date with what is built on 25 December 2026. Builds on decisions D-1 to D-8 in [system-map.md §7](system-map.md#7-decisions). Facts marked **Researched** come from web sources checked on 2026-11-17 and are linked. Everything else is a proposal for us to challenge.*

## 1. The proposal in one picture

```mermaid
flowchart TB
    subgraph Core["@freeloader/core (TypeScript, runs anywhere JS runs)"]
        IM[Importers<br/>PDF · Markdown · HTML]
        BM[Book format v1<br/>stable block IDs · UTF-16 ranges]
        AN[Analysis<br/>presentation · term weights · refiner selection]
        CX[AI context assembly<br/>prompts · schemas]
    end

    subgraph PDF["PDF engine port (one interface, a backend per platform)"]
        MJ[mupdf.js, WASM<br/>Bun on the computer · built]
        MC[MuPDF's C library in a native module<br/>Mac test app · built]
        MK[MuPDF for Android in a native module<br/>Boox · built]
    end

    subgraph Apps
        MAC[Mac app<br/>react-native-macos · test app built]
        BOOX[Boox app<br/>Expo / React Native, Android · built]
    end

    subgraph Mini["Mac mini (always on, tailnet)"]
        RL[AI relay<br/>Bun service · built]
        CLI[claude -p stream-json<br/>owner's subscription]
        KEY[API key fallback]
    end

    MAC & BOOX --> Core
    IM --> PDF
    MAC & BOOX -->|HTTPS over Tailscale, streamed| RL
    RL --> CLI
    RL -.->|if subscription path fails| KEY
```

**In words:** one TypeScript core does import, the book model, analysis and prompt building. Both apps embed it. Native code is kept small: a thin MuPDF wrapper per platform, and Swift parts where the Mac app needs them to feel native. Every AI call will go to one small relay on the Mac mini, which runs the `claude` CLI on your subscription and streams the answer back. The apps have no AI features yet.

**Where the JavaScript runs:** Bun on the computer, for scripts, tests and the relay. Hermes in both apps. The core uses the functions of neither, so it runs in both: in Hermes it made the same books as on the computer, 10 of 10 test files on the Boox's emulator and 10 of 10 in the Mac app. More on [Bun and Node](../../packages/README.md#where-bun-runs-and-where-not).

## 2. Core language: TypeScript or Go

You know both. Research and the shape of the app point to TypeScript.

| | TypeScript core | Go core |
|---|---|---|
| Runs inside the RN app | Yes, natively in Hermes | Only through `gomobile bind` → Kotlin/Swift wrapper → Expo module |
| Runs on the Mac and the Mac mini | Yes: in Bun, and in the Mac app through Hermes | Yes |
| PDF via MuPDF | mupdf.js (WASM) in Bun; MuPDF for Android on the Boox; MuPDF's C library in a native module on the Mac | `go-fitz` has **no per-character API** and no iOS build; you'd write cgo against MuPDF's C API and cross-compile per Android ABI (Researched: [go-fitz](https://github.com/gen2brain/go-fitz), [gomobile](https://pkg.go.dev/golang.org/x/mobile/cmd/gomobile)) |
| Passing data to the UI | Plain objects, no bridge | JSON or `[]byte` serialised twice: Go → native → JS |
| Markdown / HTML parsing | remark/unified, parse5: mature, and their trees map to our block types | goldmark, x/net/html: good, smaller |
| Debugging | One stack, one debugger | Two stacks across an FFI |
| Weak spot | Hermes has no JIT, so heavy parsing on the Boox is slower. Mitigated by worklet threads and native extraction | Build pipeline is the hardest part of the whole project |

**Recommendation: TypeScript for the core and the relay.** Go would be a good fit for a standalone server, but the relay is small, and in TypeScript it can share prompt and schema code with the core.

## 3. PDF engine: MuPDF behind one port

| Engine | Per-char boxes | Bold / italic / mono | Runs on Boox | Runs on Mac | Verdict |
|---|---|---|---|---|---|
| **MuPDF** | Yes (`StructuredText.walk → onChar`, quads) | Yes (`Font.isBold/isItalic/isMono`) | Official Java/JNI binding | C library in a native module. mupdf.js runs in Bun, not in the app: Hermes has no WebAssembly | **Pick** |
| pdf.js | Runs, not characters | No real flags; generic font family guess | Only inside a WebView | Yes | Weaker than what we have today |
| PDFium | Yes | Yes | Prebuilt binaries | Prebuilt binaries | Same native-glue cost as MuPDF, with no JS build |
| PDFKit (today) | Yes | Needs our own font-dictionary scan | No | Yes | Being replaced (D-6) |

Researched: [MuPDF Java StructuredText and Font](https://github.com/ArtifexSoftware/mupdf/tree/master/platform/java/src/com/artifex/mupdf/fitz), [mupdf.js FAQ](https://mupdfjs.readthedocs.io/en/latest/faq/index.html), [stext options](https://mupdf.readthedocs.io/en/1.28.0/reference/common/stext-options.html).

**The port.** The core asks for one thing: *"give me this page as lines, each with a box, a size and style flags"*. Each platform answers with the engine it has. Grouping characters into lines happens on the native side, so a 500-page book doesn't send millions of character boxes across.

**One library, two ways to reach it.** It is MuPDF everywhere. On the computer it is reached through mupdf.js. That can't run in the apps, because Hermes has no WebAssembly ([tested with the one in React Native 0.83](mac-test.md#why-mupdfjs-doesnt-run-in-the-app)), so each app has a native module. All of them only report what is on a page, and [`PageBuilder`](../../packages/pdf-mupdf/src/page-builder.ts) makes the core's lines from it.

### Proposal: one native module instead of two

> **A proposal, not tested and not built.** Today each app has its own module.

One C++ module around MuPDF's C library could serve both the Mac and the Boox. C++ is the language React Native's own modules can share between platforms.

| | [Boox module](../../apps/boox/modules/mupdf) today | [Mac module](../../apps/mac/modules/pdf-engine) today | One C++ module |
|---|---|---|---|
| Reaches MuPDF through | Its Java library, from Kotlin | Its C library, from C and Swift | Its C library, from C++ |
| MuPDF comes as | Ready-made package, 1.28.5 | Built from source, 1.28.6, about a minute | Built from source, for the Mac and for Android |
| Same version as mupdf.js, 1.28.6 | Not quite | Yes | Yes, on both |
| Row of numbers for a page | Its own codes, read by its `index.ts` | Its own codes, read by `read-page.ts` | One format, one reader, one set of tests |
| Opens | A file on storage, so a large PDF is never in memory as a whole | All bytes at once | A file on storage, on both |
| Hashes the file | Natively | In JavaScript, about 0.9 s of 1.2 s for a 2.5 MB PDF | Natively, on both |
| Own code | 199 lines of Kotlin, 66 of TypeScript | 251 lines of C and Swift, 75 of TypeScript | Not known |

- **For it:** the two modules do the same job twice, and every new thing read from a PDF, such as pictures, has to be added twice.
- **Against it:** the Boox build would need MuPDF compiled with Android's NDK, instead of a ready-made package. Android's file links still need a little Kotlin. The apps are five React Native versions apart, and both would have to accept the same module.
- **Smaller first step:** give both modules the same row of numbers and one shared reader in TypeScript, and let the Mac open files from storage with a native hash. That brings most of the gain without a new build.
- **To test first:** does one C++ module build and load in React Native 0.83 on the Mac and 0.88 on Android, and do the four test PDFs still match in full on both?

**What carries over from today.** Everything after "lines with boxes" in [import-pipeline.md §2](import-pipeline.md#2-pdf-the-stages) is plain logic: furniture, footnotes, columns, headings, chapters, blockify, reflow. It gets ported to TypeScript and fixed along the way (P-01 to P-04). The font-dictionary scan (`PDFFontScan`, 514 lines) disappears, because MuPDF reports the flags directly.

**License.** MuPDF is AGPL. It's fine for an app you build and sideload only onto your own devices. If the app is ever shared with others, check again (Researched: [Artifex Android guide](https://mupdf.readthedocs.io/en/latest/guide/using-with-android.html)).

## 4. The Mac app: react-native-macos

> **Decided on 25 December 2026:** React Native / Expo on every platform, with react-native-macos on the Mac. The app has to feel native, and Swift parts are allowed where that needs them. Electron is out.

On Android, Expo is the mainstream choice. On the Mac, the picture is weaker:

- **Versions:** `react-native-macos` is at `0.83`, several React Native versions behind Android. One repo holds both versions; Bun installs them side by side.
- **Expo modules** on macOS are "experimental"; roughly a third of the SDK modules support it.
- **Finder open, files and menus** work, with some Swift in the app delegate.
- **Shared with the Boox:** UI and core.

Researched: [react-native-macos + Expo](https://microsoft.github.io/react-native-macos/docs/guides/installing-expo-modules), [Expo additional platforms](https://docs.expo.dev/modules/additional-platform-support/).

**Tested on 25 December 2026: go, with conditions.** PDF import works with MuPDF's C library in a native module behind the same engine port; mupdf.js can't run in Hermes. The reading text needs a native text view. See [mac-test.md](mac-test.md).

What the test had to prove, including what "feels native" means, is in [open-decisions.md](open-decisions.md).

## 5. AI transport

| Option | AI inside Freeloader's screens | Uses your subscription | Streams | Works without the Mac mini | Verdict |
|---|---|---|---|---|---|
| **Plugin / connector for Claude or ChatGPT** | **No.** Connectors and ChatGPT Apps let *their* app call *your* server, and the UI lives in their app. Android handoffs return nothing to Freeloader | Only inside their app | — | — | **Ruled out** |
| Third-party "sign in with Claude" | — | Not allowed: Anthropic doesn't permit third-party apps to use claude.ai login or intermediate its tokens | — | — | **Ruled out** |
| "Sign in with ChatGPT" | Yes | Yes, GPT models only | Yes | Yes | Limited trial for partners and open-source apps; mobile not covered. Not worth it now |
| **Relay on the Mac mini over Tailscale** | Yes | Yes. `claude -p` on your own login draws from your plan | Yes, `stream-json` with partial messages and schema-checked JSON | No | **Pick** |
| Direct Anthropic API key | Yes | Billed separately; Max and Ultra plans include monthly API credits | Yes, native | Yes | **Fallback** |
| Local model on the mini (Ollama) | Yes | Free | Yes | No | An 8B model fits in 16 GB at about 16–29 tok/s; fine for short definitions, weaker than Claude for grading and quizzes. Optional later |

Researched: [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance), [Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan), [headless mode](https://code.claude.com/docs/en/headless), [Tailscale serve](https://tailscale.com/kb/1312/serve), [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs), [API credits for subscribers](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers).

### How a Define works through the relay

```mermaid
sequenceDiagram
    participant R as Reader (Boox or Mac)
    participant C as Core (in app)
    participant RL as Relay (Mac mini)
    participant CL as claude -p

    R->>C: select passage, tap Define
    C->>C: build context (wiki notes, passage, your notes)
    C->>RL: POST /ask (stream)
    RL->>CL: spawn, prompt on stdin
    CL-->>RL: text deltas
    RL-->>R: server-sent events, first words in seconds
    R--xRL: close card (disconnect)
    RL->>CL: kill process, free slot
```

**What the relay fixes from today's findings:**

- **Streaming** answers (B-05, U-08).
- **Real cancel:** a disconnect kills the process and frees its slot (F-02).
- **One queue for the whole household of devices,** with interactive calls ahead of background ones.
- **Background jobs** (wiki, refiner, subject) run on the always-on mini instead of whichever device is awake, so a new book's notes finish even when the Boox is asleep.

### Risks to watch

- **Availability.** With the mini off or the tailnet down, AI features are unavailable. The app should say so plainly and queue background jobs.
- **Terms.** A relay for your own use, on your own login, fits the published "ordinary, individual usage" wording, but no clause names this exact case.
- **`--bare` may become the default for `claude -p`,** and bare mode ignores subscription logins. Keep the API-key fallback ready behind the same relay endpoint.
- **Hosting on this Mac mini** must go through the Loki dev-ports plane: port reservation and HTTPS mapping.

## 6. Book format v1

Built, and since extended with pictures as v2: see [the format](../book-format.md).

The book model becomes the contract between the core, the apps and the relay. Changes from today:

| Today | v1 | Why |
|---|---|---|
| Blocks addressed by array position | **Stable block IDs** | Notes, threads and positions stop drifting when structure is refined (P-05) |
| Anchors are (chapter, section, word offset) | **(block ID, UTF-16 offset)** | Survives re-typing and re-ordering; UTF-16 is what JS and Kotlin count natively |
| Ranges count Swift graphemes | **UTF-16 code units** | Same numbers in every language |
| No version | **`formatVersion` + source content hash** | Migrations; re-imports reuse the existing wiki (P-11) and detect duplicates (F-20) |
| PDF drops all inline style | **Inline bold / italic / mono spans from MuPDF** | Restores emphasis and inline code in PDFs |
| Import diagnostics printed and lost | **Diagnostics stored with the book** | We can see why a book came out the way it did (P-12) |
| Tables never produced from PDF | Table kind reserved; produced once the engine supports it | — |

**Storage:** books as JSON files named by content hash; the library, positions, notes and threads in SQLite (`expo-sqlite` on Boox, the same schema on the Mac). Stable IDs and update timestamps keep sync open for later.

## 7. Define, Explain and notes, rebuilt

| Today | Rebuilt |
|---|---|
| Whole answer at once after a wait | Streamed through the relay |
| Stop leaves the process running | Stop kills it (relay disconnect) |
| Empty thread saved before the first answer | Thread saved with its first answer |
| Fresh resend drops the conversation | Relay keeps the session; a lost session is resent **with** the transcript |
| Pill shown even when AI can't answer | Pill reflects relay health: available, busy, offline |
| Notes never reach Claude | Your notes near the passage are part of the context |
| Notes can't be edited | Editable |
| Three overlapping list surfaces | One record per book: notes, threads, check-ins |
| Selection missing in focus stream | Selection works in every reading mode |
| Check-ins reachable only through playback holds | Also an explicit "check me on this section" action, independent of playback (D-3) |

## 8. Boox constraints that shape the UI

Onyx's own guidance (Researched: [OnyxAndroidDemo e-ink guide](https://github.com/onyx-intl/OnyxAndroidDemo)) asks for greyscale, no transparency, **paged rather than scrolled** content, little or no animation, and large touch targets. A refresh-control SDK (`EpdController`) exists and would need a small Kotlin module.

This conflicts directly with today's reader: infinite scroll, a sweeping amber cursor, a magnifier and spring glides. **When playback is redesigned, the Boox is the harder target and should lead.** On the Mac the same design can add motion.

Device note: current Boox models run Android 13–15 with Google Play. RAM ranges from 4 to 6 GB. More RAM helps whole-book parsing in Hermes.

## 9. Migration path

> **Status, 25 December 2026:** steps 0 to 3 are built in [`packages/`](../../packages/README.md). The reading part of step 4 is built in [`apps/boox`](../../apps/boox/README.md), without Define or notes; it converts PDFs on the device. The first test of step 5 is done in [`apps/mac`](../../apps/mac/README.md): [go, with conditions](mac-test.md).
>
> **The Swift app will be retired** once the new apps can import its library (step 6). Until then it stays as it is.

Build the new app next to the Swift one; keep reading in the Swift app until the new one is better.

```mermaid
flowchart LR
    A[0 · Golden fixtures<br/>reviewed expected output<br/>for the 4 test PDFs] --> B[1 · Core in TS<br/>book format v1 + Markdown/HTML]
    B --> C[2 · PDF on mupdf.js<br/>scored against goldens]
    C --> D[3 · Relay on the mini<br/>stream, cancel, queue]
    D --> E[4 · Boox reader<br/>paged, Define/notes]
    D --> F[5 · Mac app<br/>first test on RN-macOS]
    E & F --> G[6 · Import the Swift library<br/>retire the Swift app]
```

1. **Golden fixtures first.** Record what each test PDF *should* produce, reviewed by hand rather than copied from today's output, because today's output has known errors (P-01). Each later step is scored against them.
2. **Core** with Markdown and HTML first. They're simpler and have mature TypeScript parsers.
3. **PDF on mupdf.js** on the Mac mini, where it's fastest to iterate.
4. **Relay**, usable by the Swift app too. It can replace today's in-app CLI spawning early and fix F-02 and streaming before the new app exists.
5. **Boox reader** and **6. Mac app** in either order.
6. **Migration** of the existing library: re-import from source where possible; carry over positions, notes and threads with anchor mapping.

Step 4 is the cheapest real win: it improves the app you use today.

## 10. Open questions for the next round

1. **Mac shell:** answered on 25 December 2026. A native feel is a requirement; react-native-macos it is (see §4).
2. **Relay first?** Should step 4 come before steps 1–3, so the Swift app gets streaming and real cancel now?
3. **Where does import run?** Answered on 25 December 2026: on each device, PDFs included. If the Boox is too slow for a book, the computer can convert it by hand ([how](../../apps/boox/INSTALL.md#if-converting-on-the-boox-is-too-slow)). Still open: how long a large PDF takes on the real device.
4. **New repo or monorepo here?** Answered: the new apps live here, next to the Swift app.
5. **Which Boox?** Answered: the [Go 7](boox-go-7.md), with 4 GB.
