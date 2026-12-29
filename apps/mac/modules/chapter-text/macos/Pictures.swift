import AppKit

/// The pictures of a chapter, by id. Each is decoded when it is first asked for.
final class PictureLibrary {
  private struct Source: Decodable {
    var type: String
    /// The source of an SVG, or base64.
    var data: String
  }

  private let sources: [String: Source]
  private var images: [String: NSImage] = [:]

  static let empty = PictureLibrary([:])

  private init(_ sources: [String: Source]) { self.sources = sources }

  convenience init?(json: String) {
    guard let sources = try? JSONDecoder().decode([String: Source].self, from: Data(json.utf8)) else { return nil }
    self.init(sources)
  }

  func image(_ id: String) -> NSImage? {
    if let image = images[id] { return image }
    guard let source = sources[id] else { return nil }
    let data = source.type == "image/svg+xml" ? Data(source.data.utf8) : Data(base64Encoded: source.data)
    let image = data.flatMap(NSImage.init(data:))
    images[id] = image
    return image
  }
}

/// A picture in the text. It shrinks with the column and stays sharp, because it is drawn anew.
final class PictureAttachment: NSTextAttachment {
  struct Appearance: Decodable {
    var id: String
    var width: CGFloat
    var height: CGFloat
    var description: String
    /// Only black on nothing, so it takes the colour of the text.
    var ink: Bool?
  }

  private let size: NSSize
  private let room: CGFloat
  private let middle: CGFloat?

  /// `room` is kept free beside it. With `middle`, the height of the letters beside it,
  /// those stand at half its height instead of at its foot.
  init(_ shown: Appearance, image source: NSImage?, room: CGFloat, middle: CGFloat?) {
    size = NSSize(width: shown.width, height: shown.height)
    self.room = room
    self.middle = middle
    super.init(data: nil, ofType: nil)
    image = Self.drawing(source, size: size, ink: shown.ink ?? false)
    image?.accessibilityDescription = shown.description
  }

  required init?(coder: NSCoder) { nil }

  override func attachmentBounds(
    for attributes: [NSAttributedString.Key: Any], location: any NSTextLocation, textContainer: NSTextContainer?,
    proposedLineFragment: CGRect, position: CGPoint
  ) -> CGRect {
    let free = proposedLineFragment.width - position.x - room
    let scale = free > 0 ? min(1, free / size.width) : 1
    let height = size.height * scale
    return CGRect(x: 0, y: middle.map { ($0 - height) / 2 } ?? 0, width: size.width * scale, height: height)
  }

  private static func drawing(_ source: NSImage?, size: NSSize, ink: Bool) -> NSImage {
    let image = NSImage(size: size, flipped: false) { area in
      guard let context = NSGraphicsContext.current?.cgContext else { return false }
      if !ink {
        NSColor.white.setFill()
        area.fill()
      }
      // On a layer of its own, so that the colour reaches the drawing and not the page.
      context.beginTransparencyLayer(auxiliaryInfo: nil)
      source?.draw(in: area)
      if ink {
        NSColor.labelColor.setFill()
        area.fill(using: .sourceIn)
      }
      context.endTransparencyLayer()
      return true
    }
    // Otherwise a change to dark mode would show the old colours.
    image.cacheMode = .never
    return image
  }
}
