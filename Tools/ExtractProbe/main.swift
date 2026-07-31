import Foundation
import PDFKit

let url = URL(fileURLWithPath: CommandLine.arguments[1])
let mode = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "structure"
let doc = try PDFExtraction.extract(url: url)
if mode == "lines" {
    for l in doc.lines {
        print(String(format: "p%02d c%d y=%6.1f x=%6.1f sz=%4.1f %@%@%@%@ |%@|",
            l.page + 1, l.column, l.frame.minY, l.frame.minX, l.size,
            l.bold ? "B" : "-", l.italic ? "I" : "-", l.mono ? "M" : "-",
            l.isFootnote ? "F" : "-",
            l.text.prefix(90) as CVarArg))
    }
    exit(0)
}
let book = PDFExtraction.structure(doc, fallbackTitle: url.deletingPathExtension().lastPathComponent)
print("TITLE: \(book.title)  AUTHOR: \(book.author ?? "-")")
for d in book.diagnostics { print("DIAG: \(d)") }
print("CHAPTERS: \(book.chapters.count)")
for (ci, ch) in book.chapters.enumerated() {
    print("\n--- CH \(ci): \(ch.title)  (\(ch.sections.count) sections)")
    for (si, s) in ch.sections.enumerated() {
        let kinds = s.blocks.map { "\($0.kind)" }.joined(separator: ",")
        print("  [sec \(si)] \(s.title ?? "nil")  blocks=\(s.blocks.count) [\(kinds)]")
        if mode == "full" {
            for b in s.blocks {
                print("    <\(b.kind)\(b.label.map { " label=\($0)" } ?? "")>")
                for it in b.items { print("      \(it.marker.map { "[\($0)] " } ?? "")\(it.text)") }
            }
        }
    }
}
