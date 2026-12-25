import CryptoKit
import ExpoModulesCore

/// Gives JavaScript the pages of a PDF. Files are read one at a time, on a queue of their own.
public final class PdfEngineModule: Module {
  private let queue = DispatchQueue(label: "freeloader.pdf", qos: .userInitiated)
  private var files: [Int: OpaquePointer] = [:]
  private var lastId = 0

  public func definition() -> ModuleDefinition {
    Name("PdfEngine")

    AsyncFunction("open") { (bytes: Data) throws -> [String: Any] in
      var status: Int32 = 0
      let file = bytes.withUnsafeBytes { fl_pdf_open($0.baseAddress, $0.count, &status) }
      guard let file else { return ["status": status == PDF_PASSWORD ? "password" : "unreadable"] }
      self.lastId += 1
      self.files[self.lastId] = file
      return [
        "status": "opened", "id": self.lastId, "pageCount": fl_pdf_page_count(file),
        "title": metadata(file, "info:Title"), "author": metadata(file, "info:Author"),
      ]
    }.runOnQueue(queue)

    // Hermes takes seconds for the hash of a large file.
    AsyncFunction("sha256") { (bytes: Data) -> String in
      SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
    }.runOnQueue(queue)

    AsyncFunction("readPage") { (id: Int, index: Int) throws -> [String: Any] in
      guard let file = self.files[id] else { throw PageUnreadable(index) }
      var events = PageEvents()
      guard fl_pdf_read_page(file, Int32(index), &events) != 0 else { throw PageUnreadable(index) }
      defer { page_events_free(&events) }
      return [
        "values": Data(bytes: events.values, count: events.count * MemoryLayout<Float>.size),
        "fonts": String(cString: events.fonts),
      ]
    }.runOnQueue(queue)

    AsyncFunction("drawPage") { (id: Int, index: Int) throws -> String in
      guard let file = self.files[id], let svg = fl_pdf_draw_page(file, Int32(index)) else { throw PageUnreadable(index) }
      defer { free(svg) }
      return String(cString: svg)
    }.runOnQueue(queue)

    AsyncFunction("close") { (id: Int) in
      fl_pdf_close(self.files.removeValue(forKey: id))
    }.runOnQueue(queue)
  }
}

private func metadata(_ file: OpaquePointer, _ key: String) -> String {
  var value = [CChar](repeating: 0, count: 1024)
  return fl_pdf_metadata(file, key, &value, Int32(value.count)) != 0 ? String(cString: value) : ""
}

private final class PageUnreadable: GenericException<Int>, @unchecked Sendable {
  override var reason: String { "Page \(param + 1) can't be read" }
}
