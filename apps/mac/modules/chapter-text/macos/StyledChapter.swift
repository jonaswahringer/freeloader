import AppKit

/// The text JavaScript has styled (src/reading/styled-text.ts), as an attributed string.
struct StyledChapter {
  let string: NSAttributedString
  /// Where each paragraph's text starts, after its list marker.
  private let starts: [Int]
  /// The lines of formulas with a number, which stands at the right edge of the column.
  private let numbered: [NSRange]

  static let empty = StyledChapter(string: NSAttributedString(), starts: [], numbered: [])
  var paragraphCount: Int { starts.count }

  /// Only the view knows how wide its column is, and that changes with the window.
  func placeNumbers(in text: NSTextStorage, width: CGFloat) {
    guard !numbered.isEmpty else { return }
    text.beginEditing()
    for range in numbered {
      guard let style = (text.attribute(.paragraphStyle, at: range.location, effectiveRange: nil) as? NSParagraphStyle)?.mutableCopy() as? NSMutableParagraphStyle else { continue }
      style.tabStops = [NSTextTab(textAlignment: .right, location: width)]
      text.addAttribute(.paragraphStyle, value: style, range: range)
    }
    text.endEditing()
  }

  func location(of place: TextPlace) -> Int {
    guard starts.indices.contains(place.paragraph) else { return 0 }
    // A paragraph's first character stands for its marker too.
    let start = starts[place.paragraph]
    return min(string.length, place.offset == 0 ? (string.string as NSString).paragraphRange(for: NSRange(location: start, length: 0)).location : start + place.offset)
  }

  func place(at location: Int) -> TextPlace {
    let place = TextPlace()
    // The last paragraph whose line starts at or before the location.
    var low = 0
    var high = starts.count
    while low < high {
      let middle = (low + high) / 2
      if starts[middle] <= location { low = middle + 1 } else { high = middle }
    }
    place.paragraph = max(0, low - 1)
    place.offset = starts.isEmpty ? 0 : max(0, location - starts[place.paragraph])
    return place
  }
}

extension StyledChapter {
  private struct Paragraph: Decodable {
    var marker: String?
    var runs: [Run]
    var spaceBefore: CGFloat
    var lineHeight: CGFloat
    var indent: CGFloat
    /// Table rows: where each column after the first starts, in points.
    var columns: [CGFloat]?
    var picture: Shown?
    var number: String?
  }

  private struct Run: Decodable {
    var text: String
    var size: CGFloat
    var font: String
    var bold: Bool?
    var italic: Bool?
    var raised: CGFloat?
    var link: String?
    var color: String
  }

  private typealias Shown = PictureAttachment.Appearance

  init?(json: String, pictures: PictureLibrary) {
    guard let paragraphs = try? JSONDecoder().decode([Paragraph].self, from: Data(json.utf8)) else { return nil }
    let string = NSMutableAttributedString()
    var starts: [Int] = []
    var numbered: [NSRange] = []
    var fonts = FontCache()
    func attributes(_ run: Run) -> [NSAttributedString.Key: Any] {
      var result: [NSAttributedString.Key: Any] = [
        .font: fonts.font(size: run.size, design: run.font, bold: run.bold ?? false, italic: run.italic ?? false),
        // System colours follow dark mode and the accent colour by themselves.
        .foregroundColor: run.color == "secondary" ? NSColor.secondaryLabelColor : NSColor.labelColor,
      ]
      if let raised = run.raised { result[.baselineOffset] = raised }
      if let link = run.link.flatMap(URL.init(string:)) { result[.link] = link }
      return result
    }
    for (index, paragraph) in paragraphs.enumerated() {
      let start = string.length
      if let marker = paragraph.marker, let first = paragraph.runs.first {
        string.append(NSAttributedString(string: "\t\(marker)\t", attributes: attributes(first)))
      }
      starts.append(string.length)
      if let shown = paragraph.picture, let run = paragraph.runs.first {
        let style = attributes(run)
        let room = paragraph.number.map { NSAttributedString(string: "\($0)  ", attributes: style).size().width } ?? 0
        // A formula's number stands at the middle of its height.
        let middle = paragraph.number.flatMap { _ in (style[.font] as? NSFont)?.capHeight }
        let picture = NSMutableAttributedString(attachment: PictureAttachment(shown, image: pictures.image(shown.id), room: room, middle: middle))
        picture.addAttributes(style, range: NSRange(location: 0, length: picture.length))
        string.append(picture)
        if let number = paragraph.number { string.append(NSAttributedString(string: "\t\(number)", attributes: style)) }
      }
      for run in paragraph.runs { string.append(NSAttributedString(string: run.text, attributes: attributes(run))) }
      if index < paragraphs.count - 1 { string.append(NSAttributedString(string: "\n", attributes: paragraph.runs.last.map { attributes($0) })) }
      let whole = NSRange(location: start, length: string.length - start)
      string.addAttribute(.paragraphStyle, value: Self.style(paragraph, first: index == 0), range: whole)
      if paragraph.number != nil { numbered.append(whole) }
    }
    self.init(string: string, starts: starts, numbered: numbered)
  }

  private static func style(_ paragraph: Paragraph, first: Bool) -> NSParagraphStyle {
    let style = NSMutableParagraphStyle()
    style.minimumLineHeight = paragraph.lineHeight
    // The line of a picture is as high as the picture.
    style.maximumLineHeight = paragraph.picture == nil ? paragraph.lineHeight : 0
    style.paragraphSpacingBefore = first ? 0 : paragraph.spaceBefore
    style.headIndent = paragraph.indent
    if paragraph.marker != nil {
      style.tabStops = [NSTextTab(textAlignment: .right, location: paragraph.indent - 7), NSTextTab(textAlignment: .left, location: paragraph.indent)]
    } else {
      style.firstLineHeadIndent = paragraph.indent
      style.tabStops = (paragraph.columns ?? []).map { NSTextTab(textAlignment: .left, location: $0) }
    }
    return style
  }
}

/// Making a font is slow, and a chapter has only a few.
private struct FontCache {
  private var fonts: [String: NSFont] = [:]

  mutating func font(size: CGFloat, design: String, bold: Bool, italic: Bool) -> NSFont {
    let key = "\(design) \(size) \(bold) \(italic)"
    if let font = fonts[key] { return font }
    let weight: NSFont.Weight = bold ? .bold : .regular
    var descriptor = (design == "mono" ? NSFont.monospacedSystemFont(ofSize: size, weight: weight) : NSFont.systemFont(ofSize: size, weight: weight)).fontDescriptor
    if design == "serif" { descriptor = descriptor.withDesign(.serif) ?? descriptor }
    if italic { descriptor = descriptor.withSymbolicTraits(descriptor.symbolicTraits.union(.italic)) }
    let font = NSFont(descriptor: descriptor, size: size) ?? .systemFont(ofSize: size, weight: weight)
    fonts[key] = font
    return font
  }
}
