import Foundation

// Writes the fixture PDFs. Usage:
//
//   swift run pdffixtures [output-directory] [--only <name-fragment>]
//
// Output defaults to ../../TestPDFs relative to the package.

let books: [Doc] = [
    Tidewater.doc,
    RuntimeManual.doc,
    Thermal.doc,
    KitchenSink.doc,
]

var arguments = Array(CommandLine.arguments.dropFirst())
var filter: String?
if let flag = arguments.firstIndex(of: "--only"), flag + 1 < arguments.count {
    filter = arguments[flag + 1]
    arguments.removeSubrange(flag...(flag + 1))
}

let defaultOutput = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()   // …/Sources/pdffixtures
    .deletingLastPathComponent()   // …/Sources
    .deletingLastPathComponent()   // …/PDFFixtures
    .deletingLastPathComponent()   // …/Tools
    .deletingLastPathComponent()   // repository root
    .appendingPathComponent("TestPDFs")
let outputDirectory = arguments.first.map { URL(fileURLWithPath: $0) } ?? defaultOutput

try FileManager.default.createDirectory(at: outputDirectory, withIntermediateDirectories: true)

var failures = 0
for book in books {
    if let filter, !book.fileName.contains(filter) { continue }
    let url = outputDirectory.appendingPathComponent(book.fileName + ".pdf")
    do {
        let started = Date()
        let pages = try BookRenderer(doc: book).write(to: url)
        let bytes = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size]) as? Int ?? 0
        let kilobytes = bytes / 1024
        let elapsed = String(format: "%.1fs", Date().timeIntervalSince(started))
        print("\(url.lastPathComponent) — \(pages) pages, \(kilobytes) KB, \(elapsed)")
    } catch {
        failures += 1
        FileHandle.standardError.write(Data("\(book.fileName): \(error)\n".utf8))
    }
}

if failures > 0 { exit(1) }
