import SwiftUI
import AppKit

// Stand-ins for the two app-shell symbols the reading pipeline reaches for. The
// real ones live in the view layer, which is not compilable without SwiftData
// and the whole app around it — see this tool's README for what that costs.
func approxWordCount(_ text: String) -> Int { text.split(separator: " ").count }

enum ReadingPalette {
    static func ink(_ s: ColorScheme) -> Color {
        s == .dark ? Color(hue: 0.1056, saturation: 0.04, brightness: 0.88)
                   : Color(hue: 0.1056, saturation: 0.30, brightness: 0.16)
    }
    static func inkFaded(_ s: ColorScheme) -> Color { ink(s).opacity(s == .dark ? 0.62 : 0.72) }
    static func brand(_ s: ColorScheme) -> Color { Color(hue: 0.1056, saturation: 0.62, brightness: 0.72) }
    static func boxFill(_ s: ColorScheme) -> Color { brand(s).opacity(0.07) }
    static func boxBorder(_ s: ColorScheme) -> Color { brand(s).opacity(0.28) }
    static func codePanel(_ s: ColorScheme) -> Color { Color.black.opacity(0.3) }
}

/// A stand-in for ColumnView's drawing: every word at its laid-out frame, every
/// decoration drawn the way `decorationView` draws it.
struct Page: View {
    let layout: ChapterLayout
    let top: CGFloat
    let height: CGFloat
    var spec: ColumnLayoutSpec { layout.spec }

    var body: some View {
        ZStack(alignment: .topLeading) {
            Color(hue: 0.1, saturation: 0.06, brightness: 0.11)
            ForEach(layout.decorations.filter { $0.frame.maxY >= top && $0.frame.minY <= top + height }) { d in
                decoration(d)
            }
            ForEach(layout.words.filter { $0.frame.maxY >= top && $0.frame.minY <= top + height }, id: \.id) { w in
                Text(w.text)
                    .frame(width: w.frame.width, height: w.frame.height, alignment: .leading)
                    .position(x: w.frame.midX, y: w.frame.midY - top)
            }
        }
        .frame(width: spec.columnWidth, height: height)
    }

    @ViewBuilder func decoration(_ d: LayoutDecoration) -> some View {
        let f = CGRect(x: d.frame.minX, y: d.frame.minY - top, width: d.frame.width, height: d.frame.height)
        switch d.kind {
        case .box(let label):
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(ReadingPalette.boxFill(.dark))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(ReadingPalette.boxBorder(.dark), lineWidth: 1))
                .overlay(alignment: .topLeading) {
                    if let label {
                        Text(label.uppercased())
                            .font(.system(size: spec.fontSize * 0.6, weight: .semibold))
                            .tracking(1.8).foregroundStyle(ReadingPalette.brand(.dark))
                            .padding(.leading, spec.boxPadding).padding(.top, spec.boxPadding * 0.85)
                    }
                }
                .frame(width: f.width, height: f.height).position(x: f.midX, y: f.midY)
        case .quote:
            Capsule().fill(ReadingPalette.brand(.dark).opacity(0.5))
                .frame(width: f.width, height: f.height).position(x: f.midX, y: f.midY)
        case .attribution(let c):
            Text("— \(c)").font(.system(size: spec.fontSize * 0.72, design: .serif)).italic()
                .foregroundStyle(ReadingPalette.inkFaded(.dark))
                .frame(width: f.width, height: f.height, alignment: .topLeading).position(x: f.midX, y: f.midY)
        case .code:
            RoundedRectangle(cornerRadius: 10, style: .continuous).fill(ReadingPalette.codePanel(.dark))
                .frame(width: f.width, height: f.height).position(x: f.midX, y: f.midY)
        case .listMarker(let m):
            Text(m).font(.system(size: spec.fontSize * 0.92, design: .serif))
                .foregroundStyle(ReadingPalette.brand(.dark).opacity(0.85))
                .frame(width: max(f.width - 10, 4), height: f.height, alignment: .trailing)
                .position(x: max(f.width - 10, 4) / 2, y: f.midY)
        case .kicker(let label):
            Text(label.uppercased()).font(.system(size: spec.fontSize * 0.6, weight: .semibold))
                .tracking(1.8).foregroundStyle(ReadingPalette.brand(.dark)).lineLimit(1)
                .frame(width: f.width, height: f.height, alignment: .topLeading).position(x: f.midX, y: f.midY)
        case .noteRule:
            Rectangle().fill(ReadingPalette.boxBorder(.dark))
                .frame(width: f.width, height: 1).position(x: f.midX, y: f.minY)
        case .noteMarker(let m):
            Text(m).font(.system(size: spec.asideSize * 0.95, design: .serif))
                .foregroundStyle(ReadingPalette.brand(.dark).opacity(0.75))
                .frame(width: max(f.width - 6, 4), height: f.height, alignment: .trailing)
                .position(x: max(f.width - 6, 4) / 2, y: f.midY)
        }
    }
}

@main
struct Probe {
    @MainActor static func main() async throws {
        let url = URL(fileURLWithPath: CommandLine.arguments[1])
        let chapterIndex = Int(CommandLine.arguments[2]) ?? 1
        let top = CGFloat(Double(CommandLine.arguments[3]) ?? 0)
        let out = CommandLine.arguments[4]
        let doc = try PDFExtraction.extract(url: url)
        let book = PDFExtraction.structure(doc, fallbackTitle: "probe")
        let chapter = book.chapters[chapterIndex]
        let source = ChapterSource(
            id: "probe", kicker: "Chapter", title: chapter.title,
            sections: chapter.sections.map {
                ChapterSource.Section(title: $0.title, blocks: $0.blocks, legacyTextIfNeeded: "")
            }
        )
        let built = await ChapterBuilder.shared.built(for: source, size: 20, scheme: .dark)
        let spec = ColumnLayoutSpec(fontSize: 20, pageWidth: 700, dark: true)
        let layout = await ChapterLayoutEngine.shared.layout(built, spec: spec)
        let renderer = ImageRenderer(content: Page(layout: layout, top: top, height: 900))
        renderer.scale = 2
        guard let image = renderer.nsImage,
              let tiff = image.tiffRepresentation,
              let rep = NSBitmapImageRep(data: tiff),
              let png = rep.representation(using: .png, properties: [:]) else {
            print("render failed"); return
        }
        try png.write(to: URL(fileURLWithPath: out))
        print("wrote \(out)")
    }
}
