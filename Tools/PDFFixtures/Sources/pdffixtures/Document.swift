import CoreGraphics
import Foundation

// The document model the fixture books are written against. Everything a book
// file touches lives here: `Doc`, `Chapter`, `Block`, and the `Artwork` menu.
// Prose carries its own inline markup (see Markup.swift) so a book file is
// mostly plain strings.

struct Doc {
    var title: String
    var author: String
    var subtitle: String?
    var fileName: String
    /// Fonts, page size, columns, accent colour.
    var theme: Theme
    /// Drawn on page 1 alone, above the title block, when present.
    var coverArt: Artwork?
    var chapters: [Chapter]
}

struct Chapter {
    /// Printed as the opening display heading.
    var title: String
    /// What the running header shows on the left. Defaults to `title`.
    var runningTitle: String?
    var blocks: [Block]

    init(title: String, runningTitle: String? = nil, blocks: [Block]) {
        self.title = title
        self.runningTitle = runningTitle
        self.blocks = blocks
    }

    var header: String { runningTitle ?? title }
}

enum Block {
    /// Section heading. Level 1 is the largest sub-chapter tier.
    case heading(level: Int, text: String)
    /// Body prose. `dropCap` sets the first letter as a three-line initial.
    case paragraph(String, indent: Bool = true, dropCap: Bool = false)
    /// Block quotation, indented, with an optional citation line.
    case quote(String, attribution: String? = nil)
    /// Small italic epigraph under a chapter opening.
    case epigraph(String, attribution: String? = nil)
    /// Monospaced listing. Lines are never reflowed.
    case code(String, language: String? = nil, caption: String? = nil)
    case bullets([String])
    case numbered([String])
    /// Callout / sidebar card: a bold label line then prose.
    case callout(label: String, body: String)
    /// Vector diagram or raster plate with a numbered caption.
    case figure(Artwork, number: String, caption: String)
    case table(Table)
    /// Display equation, centred, with an optional right-hand number.
    case formula(String, number: String? = nil)
    /// Term/definition pairs, e.g. a glossary run.
    case definitions([(String, String)])
    /// Verse or an address block: lines kept exactly as written.
    case verse([String])
    case rule
    case space(CGFloat)
    case pageBreak
}

struct Table {
    var caption: String?
    var number: String?
    var headers: [String]
    var rows: [[String]]
    /// Per-column alignment; defaults to left for the first column, right for
    /// the rest (the shape numeric tables want).
    var alignments: [TextAlign]?

    init(number: String? = nil, caption: String? = nil, headers: [String],
         rows: [[String]], alignments: [TextAlign]? = nil) {
        self.number = number
        self.caption = caption
        self.headers = headers
        self.rows = rows
        self.alignments = alignments
    }

    func alignment(_ column: Int) -> TextAlign {
        if let alignments, column < alignments.count { return alignments[column] }
        return column == 0 ? .left : .right
    }
}

enum TextAlign { case left, center, right }

// MARK: - Artwork

/// The closed menu of drawable art. Vector cases render straight into the PDF
/// context (so their labels stay real text); `.plate` and `.micrograph` build a
/// bitmap first, which is what exercises image extraction downstream.
enum Artwork {
    /// Boxes joined top-to-bottom by arrows, with optional side branches.
    case flow(steps: [String], branches: [Int: String] = [:])
    /// Labelled boxes in rows, drawn as a stack of layers.
    case layers(rows: [[String]], caption: String? = nil)
    case barChart(title: String, unit: String, values: [(String, Double)])
    case lineChart(title: String, xLabels: [String], series: [(String, [Double])])
    case scatter(title: String, xLabel: String, yLabel: String, points: [(Double, Double)], fit: Bool)
    case pie(title: String, slices: [(String, Double)])
    /// Actors across the top, messages as labelled arrows between their lifelines.
    case sequence(actors: [String], messages: [(Int, Int, String)])
    /// States joined by labelled arcs, laid out on a circle.
    case stateMachine(states: [String], transitions: [(Int, Int, String)])
    case timeline(events: [(String, String)])
    case venn(left: String, right: String, overlap: String)
    /// Procedural "photograph": a landscape plate built from a seeded gradient.
    case plate(seed: UInt64, mood: PlateMood)
    /// Procedural greyscale micrograph — speckled, high-contrast, science-y.
    case micrograph(seed: UInt64)
    /// A grid of measured squares — the figure equivalent of a heatmap.
    case heatmap(title: String, rowLabels: [String], colLabels: [String], values: [[Double]])

    /// How tall this figure wants to be at a given width. Diagrams made of
    /// boxes have an intrinsic size — a four-step flow is four boxes tall, not
    /// a fixed fraction of the measure — and sizing them by ratio alone either
    /// stretches the boxes into posters or strands white space above the
    /// caption. Charts, which do scale, keep their ratios.
    func height(for width: CGFloat) -> CGFloat {
        switch self {
        case .flow(let steps, _):
            return min(width * 1.25, CGFloat(steps.count) * 42 + CGFloat(steps.count - 1) * 16)
        case .layers(let rows, let caption):
            return min(width * 0.95, CGFloat(rows.count) * 38 + CGFloat(rows.count - 1) * 7
                       + (caption == nil ? 0 : 12))
        case .timeline(let events):
            return min(width * 1.1, CGFloat(events.count) * 34 + 10)
        case .sequence(_, let messages):
            return min(width * 1.25, 34 + CGFloat(messages.count) * 24)
        case .stateMachine(let states, _):
            return min(width * 0.95, 150 + CGFloat(states.count) * 14)
        case .barChart: return width * 0.62
        case .lineChart: return width * 0.60
        case .scatter: return width * 0.72
        case .pie: return width * 0.66
        case .venn: return width * 0.58
        case .plate: return width * 0.66
        case .micrograph: return width * 0.72
        case .heatmap(_, let rows, _, _):
            return min(width * 1.0, 46 + CGFloat(rows.count) * 30)
        }
    }
}

enum PlateMood {
    case dawn, dusk, storm, forest, coast, city
}
