import CoreGraphics
import CoreText
import Foundation

// The typesetter. Blocks flow through columns; columns fill pages; footnotes
// settle to the foot of the column that referenced them; running heads and the
// contents page are filled in on a second pass, once the page numbers are known.
//
// Layout is deterministic — same input, same PDF — which is the property that
// makes these files usable as fixtures.

final class BookRenderer {
    private let doc: Doc
    private var theme: Theme { doc.theme }

    /// Chapter index → page it opens on. Empty on the first pass.
    private var chapterPages: [Int: Int] = [:]
    private var totalPages = 0

    private var ctx: CGContext!
    private var footnotes = FootnoteRegistry()
    private var pageIndex = 0          // 1-based once a page is open
    private var columnIndex = 0
    private var y: CGFloat = 0         // top-down, from the page's top edge
    private var runningHead = ""
    private var suppressHead = false
    private var pendingFootnotes: [(Int, NSAttributedString)] = []
    private var footnoteReserve: CGFloat = 0
    private var lastBlockWasHeading = false

    init(doc: Doc) { self.doc = doc }

    // MARK: - Entry point

    @discardableResult
    func write(to url: URL) throws -> Int {
        // Pass one only exists to learn the page count and where chapters land.
        let scratch = NSMutableData()
        if let consumer = CGDataConsumer(data: scratch) {
            run(consumer: consumer)
        }
        let measured = totalPages
        let starts = chapterPages

        guard let consumer = CGDataConsumer(url: url as CFURL) else {
            throw FixtureError.cannotWrite(url)
        }
        totalPages = measured
        chapterPages = starts
        run(consumer: consumer, finalPass: true)
        return totalPages
    }

    private func run(consumer: CGDataConsumer, finalPass: Bool = false) {
        var mediaBox = CGRect(origin: .zero, size: theme.pageSize)
        let info: [String: Any] = [
            kCGPDFContextTitle as String: doc.title,
            kCGPDFContextAuthor as String: doc.author,
            kCGPDFContextCreator as String: "Freeloader PDF fixtures",
            kCGPDFContextSubject as String: doc.subtitle ?? doc.title,
        ]
        guard let context = CGContext(consumer: consumer, mediaBox: &mediaBox,
                                      info as CFDictionary) else { return }
        ctx = context
        footnotes = FootnoteRegistry()
        pageIndex = 0
        if !finalPass { chapterPages = [:] }

        titlePage()
        contentsPage(finalPass: finalPass)

        for (index, chapter) in doc.chapters.enumerated() {
            openChapter(chapter, index: index)
            for block in chapter.blocks { render(block) }
        }
        endPage()
        totalPages = pageIndex
        context.closePDF()
        ctx = nil
    }

    // MARK: - Page furniture

    /// Converts a top-down layout rect into the PDF context's bottom-up space.
    private func flip(x: CGFloat, top: CGFloat, width: CGFloat, height: CGFloat) -> CGRect {
        CGRect(x: x, y: theme.pageSize.height - top - height, width: width, height: height)
    }

    private var columnLeft: CGFloat {
        theme.marginInner + (theme.columnWidth + theme.columnGap) * CGFloat(columnIndex)
    }

    private var columnBottom: CGFloat {
        theme.pageSize.height - theme.marginBottom - footnoteReserve
    }

    private func beginPage(head: String? = nil, suppressHead: Bool = false) {
        endPage()
        ctx.beginPDFPage(nil)
        pageIndex += 1
        // A fixture that pages forever is a bug, not a long book: fail loudly.
        precondition(pageIndex < 1500, "runaway pagination in \(doc.fileName)")
        columnIndex = 0
        y = theme.marginTop
        pendingFootnotes = []
        footnoteReserve = 0
        self.suppressHead = suppressHead
        if let head { runningHead = head }
        lastBlockWasHeading = false
    }

    private func endPage() {
        guard pageIndex > 0 else { return }
        flushFootnotes()
        drawRunningHead()
        ctx.endPDFPage()
    }

    private func nextColumn() {
        flushFootnotes()
        if columnIndex + 1 < theme.columns {
            columnIndex += 1
            y = theme.marginTop
            pendingFootnotes = []
            footnoteReserve = 0
            lastBlockWasHeading = false
        } else {
            beginPage()
        }
    }

    private func drawRunningHead() {
        guard !suppressHead || theme.headOnOpenings, !runningHead.isEmpty else { return }
        let font = Fonts.font(theme.furnitureFamily, [], theme.furnitureSize)
        let top = theme.marginTop - 26
        let baseline = theme.pageSize.height - top - theme.furnitureSize
        let left = theme.headerUppercased ? runningHead.uppercased() : runningHead
        let spaced = theme.headerUppercased ? letterspaced(left) : left
        Pen.text(ctx, spaced, font: font, color: Ink.gray(0.45),
                 at: CGPoint(x: theme.marginInner, y: baseline))

        let folio = totalPages > 0 ? pageLabel(pageIndex, of: totalPages) : ""
        if !folio.isEmpty {
            Pen.text(ctx, folio, font: font, color: Ink.gray(0.45),
                     at: CGPoint(x: theme.pageSize.width - theme.marginOuter, y: baseline),
                     align: .right)
        }
        Pen.line(ctx, from: CGPoint(x: theme.marginInner, y: baseline - 6),
                 to: CGPoint(x: theme.pageSize.width - theme.marginOuter, y: baseline - 6),
                 color: Ink.gray(0.82), width: 0.4)
    }

    /// Each press words its folio differently; the variants keep the importer's
    /// furniture-stripping honest.
    private func pageLabel(_ page: Int, of total: Int) -> String {
        switch theme.columns {
        case 2: return "\(page) of \(total)"
        default:
            return theme.bodyFamily.regular.first == "HelveticaNeue"
                ? "Page \(page) / \(total)"
                : "Page \(page) of \(total)"
        }
    }

    private func letterspaced(_ s: String) -> String {
        s.map(String.init).joined(separator: "\u{2009}")
    }

    // MARK: - Front matter

    private func titlePage() {
        beginPage(head: doc.title, suppressHead: true)
        var top = theme.marginTop + 4

        if let art = doc.coverArt {
            let width = theme.textWidth
            let height = min(art.height(for: width), theme.textHeight * 0.46)
            art.draw(in: flip(x: theme.marginInner, top: top, width: width, height: height),
                     ctx: ctx, theme: theme)
            top += height + 34
        } else {
            top += theme.textHeight * 0.16
        }

        let titleFont = Fonts.font(theme.headingFamily, .bold, theme.headingSize(0) * 1.5)
        let titleStyle = ParagraphSpec(align: .center, lineHeight: theme.headingSize(0) * 1.72).make()
        let title = NSAttributedString(string: doc.title, attributes: [
            .ctFont: titleFont, .paragraphStyleCT: titleStyle, .ctColor: theme.ink,
        ])
        top += draw(title, at: top, width: theme.textWidth, x: theme.marginInner) + 12

        if let subtitle = doc.subtitle {
            let font = Fonts.font(theme.bodyFamily, .italic, theme.bodySize * 1.22)
            let style = ParagraphSpec(align: .center, lineHeight: theme.bodySize * 1.6).make()
            let text = NSAttributedString(string: subtitle, attributes: [
                .ctFont: font, .paragraphStyleCT: style, .ctColor: theme.faintInk,
            ])
            top += draw(text, at: top, width: theme.textWidth, x: theme.marginInner) + 18
        }

        Pen.line(ctx, from: CGPoint(x: theme.pageSize.width / 2 - 40,
                                    y: theme.pageSize.height - top - 6),
                 to: CGPoint(x: theme.pageSize.width / 2 + 40, y: theme.pageSize.height - top - 6),
                 color: theme.accent, width: 0.9)
        top += 26

        let authorFont = Fonts.font(theme.headingFamily, [], theme.bodySize * 1.16)
        let authorStyle = ParagraphSpec(align: .center, lineHeight: theme.bodySize * 1.5).make()
        let author = NSAttributedString(string: letterspaced(doc.author.uppercased()), attributes: [
            .ctFont: authorFont, .paragraphStyleCT: authorStyle, .ctColor: theme.ink,
        ])
        _ = draw(author, at: top, width: theme.textWidth, x: theme.marginInner)

        // Imprint line at the foot, the way a title page carries one.
        let imprint = Fonts.font(theme.furnitureFamily, [], theme.furnitureSize)
        Pen.text(ctx, "A Freeloader test fixture · generated from source, not scanned",
                 font: imprint, color: Ink.gray(0.58),
                 at: CGPoint(x: theme.pageSize.width / 2,
                             y: theme.marginBottom - 10), align: .center)
    }

    private func contentsPage(finalPass: Bool) {
        beginPage(head: "Contents", suppressHead: true)
        y = theme.marginTop + 8

        let font = Fonts.font(theme.headingFamily, .bold, theme.headingSize(1))
        let heading = NSAttributedString(string: "Contents", attributes: [
            .ctFont: font,
            .paragraphStyleCT: ParagraphSpec(lineHeight: theme.headingSize(1) * 1.3).make(),
            .ctColor: theme.ink,
        ])
        y += draw(heading, at: y, width: theme.textWidth, x: theme.marginInner) + 18

        let entryFont = Fonts.font(theme.bodyFamily, [], theme.bodySize)
        let numberFont = Fonts.font(theme.furnitureFamily, [], theme.bodySize * 0.92)
        for (index, chapter) in doc.chapters.enumerated() {
            let title = Markup.plain(chapter.title)
            let page = chapterPages[index]
            let baseline = theme.pageSize.height - y - theme.bodySize
            let titleWidth = Pen.text(ctx, title, font: entryFont, color: theme.ink,
                                      at: CGPoint(x: theme.marginInner, y: baseline))
            if let page, finalPass {
                let label = "\(page)"
                let labelWidth = Pen.width(label, font: numberFont)
                let right = theme.pageSize.width - theme.marginOuter
                Pen.text(ctx, label, font: numberFont, color: theme.faintInk,
                         at: CGPoint(x: right, y: baseline), align: .right)
                // Dot leaders, stopping clear of both ends.
                let from = theme.marginInner + titleWidth + 6
                let to = right - labelWidth - 6
                if to > from {
                    let dot = Pen.width("·", font: numberFont)
                    var x = from
                    while x < to {
                        Pen.text(ctx, "·", font: numberFont, color: Ink.gray(0.72),
                                 at: CGPoint(x: x, y: baseline))
                        x += dot + 2.4
                    }
                }
            }
            y += theme.bodySize * 1.9
        }
    }

    private func openChapter(_ chapter: Chapter, index: Int) {
        beginPage(head: Markup.plain(chapter.header), suppressHead: true)
        chapterPages[index] = pageIndex
        y = theme.marginTop + theme.textHeight * 0.10

        let font = Fonts.font(theme.headingFamily, .bold, theme.headingSize(0))
        let style = ParagraphSpec(align: theme.columns > 1 ? .left : .center,
                                  lineHeight: theme.headingSize(0) * 1.24).make()
        let title = NSAttributedString(string: Markup.plain(chapter.title), attributes: [
            .ctFont: font, .paragraphStyleCT: style, .ctColor: theme.ink,
        ])
        let width = theme.columns > 1 ? theme.textWidth : theme.textWidth * 0.86
        let x = theme.columns > 1 ? theme.marginInner : theme.marginInner + theme.textWidth * 0.07
        y += draw(title, at: y, width: width, x: x)
        y += 10

        // In a two-column setting the rule belongs to the first column alone —
        // run it the width of the page and it strikes through the text beside it.
        let ruleY = theme.pageSize.height - y
        let inset: CGFloat = theme.columns > 1 ? 0 : theme.textWidth * 0.34
        let ruleRight = theme.columns > 1
            ? theme.marginInner + theme.columnWidth
            : theme.pageSize.width - theme.marginOuter - inset
        Pen.line(ctx, from: CGPoint(x: theme.marginInner + inset, y: ruleY),
                 to: CGPoint(x: ruleRight, y: ruleY),
                 color: theme.accent, width: 0.8)
        y += 24
        lastBlockWasHeading = true
    }

    // MARK: - Block dispatch

    private func render(_ block: Block) {
        switch block {
        case .heading(let level, let text):
            heading(level: level, text: text)
        case .paragraph(let text, let indent, let dropCap):
            paragraph(text, indent: indent, dropCap: dropCap)
        case .quote(let text, let attribution):
            quote(text, attribution: attribution)
        case .epigraph(let text, let attribution):
            epigraph(text, attribution: attribution)
        case .code(let source, let language, let caption):
            code(source, language: language, caption: caption)
        case .bullets(let items):
            list(items, numbered: false)
        case .numbered(let items):
            list(items, numbered: true)
        case .callout(let label, let body):
            callout(label: label, body: body)
        case .figure(let art, let number, let caption):
            figure(art, number: number, caption: caption)
        case .table(let table):
            self.table(table)
        case .formula(let text, let number):
            formula(text, number: number)
        case .definitions(let entries):
            definitions(entries)
        case .verse(let lines):
            verse(lines)
        case .rule:
            ornament()
        case .space(let amount):
            y += amount
        case .pageBreak:
            beginPage()
        }
        if case .heading = block { lastBlockWasHeading = true } else { lastBlockWasHeading = false }
    }

    // MARK: - Text flow

    private var bodyStyle: MarkupStyle {
        MarkupStyle(family: theme.bodyFamily, mono: theme.mono, size: theme.bodySize,
                    color: theme.ink, monoSize: theme.codeSize + 0.6,
                    hyphenate: theme.hyphenate)
    }

    /// Draws an already-attributed block at `top` without pagination. Returns
    /// the height it used.
    @discardableResult
    private func draw(_ text: NSAttributedString, at top: CGFloat, width: CGFloat,
                      x: CGFloat) -> CGFloat {
        let setter = CTFramesetterCreateWithAttributedString(text)
        let size = CTFramesetterSuggestFrameSizeWithConstraints(
            setter, CFRange(location: 0, length: 0), nil,
            CGSize(width: width, height: .greatestFiniteMagnitude), nil)
        let box = flip(x: x, top: top, width: width, height: ceil(size.height) + 1)
        let frame = CTFramesetterCreateFrame(setter, CFRange(location: 0, length: 0),
                                             CGPath(rect: box, transform: nil), nil)
        CTFrameDraw(frame, ctx)
        return ceil(size.height)
    }

    /// The core paginating flow: lays `text` into the current column, breaking
    /// across columns and pages, reserving room for any footnotes its visible
    /// text pulls onto the page as it goes.
    private func flow(_ text: NSAttributedString, indentLeft: CGFloat = 0,
                      indentRight: CGFloat = 0, spaceBefore: CGFloat = 0,
                      spaceAfter: CGFloat = 0, minimumLines: Int = 2,
                      decorate: ((CGRect) -> Void)? = nil) {
        guard text.length > 0 else { return }
        let width = theme.columnWidth - indentLeft - indentRight
        guard width > 40 else { return }
        let setter = CTFramesetterCreateWithAttributedString(text)
        var location = 0
        var first = true
        /// Set whenever this block moves itself to a fresh column. A block that
        /// still doesn't fit there will never fit anywhere, so the second
        /// attempt takes what it can get rather than paging on forever.
        var movedAlready = false

        while location < text.length {
            if first { y += spaceBefore }
            let lineHeight = theme.lineHeight
            if columnBottom - y < lineHeight * CGFloat(min(minimumLines, 2)), !movedAlready {
                movedAlready = true
                nextColumn()
                continue
            }

            // Fit, then re-fit if the fitted text drags footnotes onto the page
            // and so shrinks the space it had to fit into.
            var fitted = CFRange()
            let available = max(columnBottom - y, lineHeight * 2)
            var extraReserve: CGFloat = 0
            var height: CGFloat = 0
            for _ in 0..<4 {
                // Footnotes never squeeze the text below two lines. Past that
                // they run into the bottom margin instead — which is what a
                // real page does, and it keeps this loop terminating.
                let capped = min(extraReserve, max(0, available - lineHeight * 2))
                let size = CTFramesetterSuggestFrameSizeWithConstraints(
                    setter, CFRange(location: location, length: 0), nil,
                    CGSize(width: width, height: available - capped), &fitted)
                height = ceil(size.height)
                let markers = footnoteMarkers(in: text, range: fitted)
                let needed = footnoteHeight(adding: markers) - footnoteReserve
                if abs(needed - extraReserve) < 0.5 { break }
                extraReserve = needed
            }
            if fitted.length == 0 {
                if movedAlready { break }
                movedAlready = true
                nextColumn()
                continue
            }

            // Don't strand a single line at the foot of a column.
            let linesFitted = Int((height / lineHeight).rounded())
            if first, location == 0, !movedAlready,
               linesFitted < minimumLines, location + fitted.length < text.length {
                movedAlready = true
                nextColumn()
                continue
            }

            let box = flip(x: columnLeft + indentLeft, top: y, width: width, height: height + 1)
            decorate?(box)
            let frame = CTFramesetterCreateFrame(setter, CFRange(location: location, length: fitted.length),
                                                 CGPath(rect: box, transform: nil), nil)
            drawLines(frame, of: text, in: box)

            for number in footnoteMarkers(in: text, range: fitted) { addFootnote(number) }
            y += height
            location += fitted.length
            first = false
            if location < text.length {
                movedAlready = false
                nextColumn()
            }
        }
        y += spaceAfter
    }

    /// Draws a frame a line at a time so each hyphen can follow the line it
    /// belongs to. CoreText breaks at a soft hyphen but draws nothing there, so
    /// the hyphen is ours to add, set just past the measure — hanging it in the
    /// margin is a real setting convention and leaves the justified line
    /// untouched. Order matters as much as position: a hyphen emitted after the
    /// whole frame lands in the content stream out of sequence, and text
    /// extraction then reads it as a line of its own instead of the tail of the
    /// broken word.
    private func drawLines(_ frame: CTFrame, of text: NSAttributedString, in box: CGRect) {
        guard let lines = CTFrameGetLines(frame) as? [CTLine], !lines.isEmpty else {
            CTFrameDraw(frame, ctx)
            return
        }
        var origins = [CGPoint](repeating: .zero, count: lines.count)
        CTFrameGetLineOrigins(frame, CFRange(location: 0, length: 0), &origins)
        let string = text.string as NSString

        for (index, line) in lines.enumerated() {
            let origin = CGPoint(x: box.minX + origins[index].x, y: box.minY + origins[index].y)
            ctx.textPosition = origin
            CTLineDraw(line, ctx)

            let range = CTLineGetStringRange(line)
            let last = range.location + range.length - 1
            guard last >= 0, last < string.length, string.character(at: last) == 0x00AD else { continue }
            let attributes = text.attributes(at: last, effectiveRange: nil)
            guard let font = attributes[.ctFont] else { continue }
            let color = attributes[.ctColor].map { $0 as! CGColor } ?? theme.ink
            let width = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
            Pen.text(ctx, "-", font: font as! CTFont, color: color,
                     at: CGPoint(x: origin.x + width, y: origin.y))
        }
    }

    // MARK: - Footnotes

    private func footnoteMarkers(in text: NSAttributedString, range: CFRange) -> [Int] {
        guard range.length > 0 else { return [] }
        var found: [Int] = []
        let ns = NSRange(location: range.location, length: min(range.length, text.length - range.location))
        text.enumerateAttribute(.fixtureFootnote, in: ns) { value, _, _ in
            if let number = value as? Int { found.append(number) }
        }
        return found
    }

    private func footnoteEntry(_ number: Int) -> NSAttributedString {
        let style = MarkupStyle(family: theme.bodyFamily, mono: theme.mono,
                                size: theme.footnoteSize, color: theme.faintInk)
        let body = Markup.attributed(footnotes.text(number) ?? "", style: style)
        let line = NSMutableAttributedString(string: "\(number)  ", attributes: [
            .ctFont: Fonts.font(theme.bodyFamily, [], theme.footnoteSize * 0.9),
            .ctBaselineOffset: theme.footnoteSize * 0.28,
            .ctColor: theme.faintInk,
        ])
        line.append(body)
        line.addAttribute(.paragraphStyleCT,
                          value: ParagraphSpec(lineHeight: theme.footnoteSize * 1.28,
                                               headIndent: 9, spacingAfter: 2).make(),
                          range: NSRange(location: 0, length: line.length))
        return line
    }

    private func footnoteHeight(adding numbers: [Int]) -> CGFloat {
        let all = pendingFootnotes.map(\.0) + numbers.filter { number in
            !pendingFootnotes.contains { $0.0 == number }
        }
        guard !all.isEmpty else { return 0 }
        var height: CGFloat = 10   // separator rule plus its air
        for number in all {
            let entry = footnoteEntry(number)
            let setter = CTFramesetterCreateWithAttributedString(entry)
            let size = CTFramesetterSuggestFrameSizeWithConstraints(
                setter, CFRange(location: 0, length: 0), nil,
                CGSize(width: theme.columnWidth, height: .greatestFiniteMagnitude), nil)
            height += ceil(size.height)
        }
        return height + 4
    }

    private func addFootnote(_ number: Int) {
        guard !pendingFootnotes.contains(where: { $0.0 == number }) else { return }
        pendingFootnotes.append((number, footnoteEntry(number)))
        footnoteReserve = footnoteHeight(adding: [])
    }

    private func flushFootnotes() {
        guard !pendingFootnotes.isEmpty else { return }
        let bottom = theme.pageSize.height - theme.marginBottom
        var top = bottom - footnoteReserve + 8
        Pen.line(ctx, from: CGPoint(x: columnLeft, y: theme.pageSize.height - top + 5),
                 to: CGPoint(x: columnLeft + theme.columnWidth * 0.32, y: theme.pageSize.height - top + 5),
                 color: Ink.gray(0.68), width: 0.5)
        for (_, entry) in pendingFootnotes {
            top += draw(entry, at: top, width: theme.columnWidth, x: columnLeft)
        }
        pendingFootnotes = []
        footnoteReserve = 0
    }

    // MARK: - Blocks

    private func heading(level: Int, text: String) {
        let size = theme.headingSize(min(level, 3))
        let isMinor = level >= 3
        let style = MarkupStyle(family: theme.headingFamily, mono: theme.mono, size: size,
                                color: level == 1 ? theme.accent : theme.ink,
                                base: isMinor ? [.bold, .italic] : .bold)
        let attributed = NSMutableAttributedString(attributedString:
            Markup.attributed(text, style: style))
        attributed.addAttribute(.paragraphStyleCT,
                                value: ParagraphSpec(lineHeight: size * 1.26).make(),
                                range: NSRange(location: 0, length: attributed.length))

        // A heading alone at the foot of a column is a bad break: push it on.
        let needed = size * 1.3 + theme.lineHeight * 2
        y += level == 1 ? 17 : 13
        if columnBottom - y < needed { nextColumn() }
        flow(attributed, spaceAfter: isMinor ? 3 : 6, minimumLines: 1)
    }

    private func paragraph(_ text: String, indent: Bool, dropCap: Bool) {
        var source = text
        var capital: String?
        if dropCap, let first = source.first, first.isLetter {
            capital = String(first)
            source = String(source.dropFirst())
        }

        let attributed = NSMutableAttributedString(attributedString:
            Markup.attributed(source, style: bodyStyle, footnotes: footnotes))
        let wantsIndent = indent && !lastBlockWasHeading && !dropCap
        var spec = ParagraphSpec(align: theme.justified ? .justified : .left,
                                 lineHeight: theme.lineHeight,
                                 firstLineIndent: wantsIndent ? theme.paragraphIndent : 0,
                                 spacingAfter: theme.paragraphSpacing)

        if let capital {
            // Three-line initial: the first lines are indented past the letter,
            // which CoreText will do for us with a head indent on those lines
            // only — so the cap paragraph is split at the third line.
            let capSize = theme.lineHeight * 2.7
            let capFont = Fonts.font(theme.headingFamily, .bold, capSize)
            let capWidth = Pen.width(capital, font: capFont) + 5
            let indented = NSMutableAttributedString(attributedString: attributed)
            spec.firstLineIndent = capWidth
            spec.headIndent = capWidth
            indented.addAttribute(.paragraphStyleCT, value: spec.make(),
                                  range: NSRange(location: 0, length: indented.length))

            // Only the first three lines clear the letter; the rest run full out.
            let setter = CTFramesetterCreateWithAttributedString(indented)
            var fitted = CFRange()
            _ = CTFramesetterSuggestFrameSizeWithConstraints(
                setter, CFRange(location: 0, length: 0), nil,
                CGSize(width: theme.columnWidth - capWidth, height: theme.lineHeight * 3.05), &fitted)

            if columnBottom - y < theme.lineHeight * 4 { nextColumn() }
            let capTop = y + theme.lineHeight * 0.30
            Pen.text(ctx, capital, font: capFont, color: theme.accent,
                     at: CGPoint(x: columnLeft,
                                 y: theme.pageSize.height - capTop - capSize * 0.74))

            let head = indented.attributedSubstring(from: NSRange(location: 0, length: fitted.length))
            flow(head, minimumLines: 1)
            if fitted.length < indented.length {
                let tailRange = NSRange(location: fitted.length, length: indented.length - fitted.length)
                let tail = NSMutableAttributedString(attributedString:
                    attributed.attributedSubstring(from: tailRange))
                var tailSpec = spec
                tailSpec.firstLineIndent = 0
                tailSpec.headIndent = 0
                tail.addAttribute(.paragraphStyleCT, value: tailSpec.make(),
                                  range: NSRange(location: 0, length: tail.length))
                flow(tail, minimumLines: 1)
            }
            return
        }

        attributed.addAttribute(.paragraphStyleCT, value: spec.make(),
                                range: NSRange(location: 0, length: attributed.length))
        // CoreText only applies paragraph spacing between paragraphs sharing a
        // frame, and each paragraph here gets its own — so the space after is
        // the renderer's to add, or an unindented theme runs its paragraphs
        // together.
        flow(attributed, spaceAfter: theme.paragraphSpacing)
    }

    private func quote(_ text: String, attribution: String?) {
        let inset = theme.paragraphIndent + 8
        let style = MarkupStyle(family: theme.bodyFamily, mono: theme.mono, size: theme.quoteSize,
                                color: theme.ink, base: theme.columns > 1 ? [] : .italic,
                                hyphenate: theme.hyphenate)
        let attributed = NSMutableAttributedString(attributedString:
            Markup.attributed(text, style: style, footnotes: footnotes))
        let lineHeight = theme.quoteSize * theme.leading
        attributed.addAttribute(.paragraphStyleCT,
                                value: ParagraphSpec(align: theme.justified ? .justified : .left,
                                                     lineHeight: lineHeight).make(),
                                range: NSRange(location: 0, length: attributed.length))
        y += 8
        flow(attributed, indentLeft: inset, indentRight: inset * 0.6) { box in
            // A hairline rule down the left of the quotation.
            Pen.line(self.ctx, from: CGPoint(x: box.minX - 12, y: box.minY + 2),
                     to: CGPoint(x: box.minX - 12, y: box.maxY - 2),
                     color: self.theme.accent.copy(alpha: 0.5) ?? self.theme.accent, width: 1.2)
        }
        if let attribution {
            let font = Fonts.font(theme.bodyFamily, theme.columns > 1 ? .italic : [],
                                  theme.quoteSize * 0.92)
            let line = NSMutableAttributedString(string: "\u{2014} " + attribution, attributes: [
                .ctFont: font, .ctColor: theme.faintInk,
                .paragraphStyleCT: ParagraphSpec(align: .right, lineHeight: lineHeight).make(),
            ])
            flow(line, indentLeft: inset, indentRight: inset * 0.6, spaceBefore: 2, minimumLines: 1)
        }
        y += 9
    }

    private func epigraph(_ text: String, attribution: String?) {
        let inset = theme.columnWidth * 0.16
        let style = MarkupStyle(family: theme.bodyFamily, mono: theme.mono,
                                size: theme.bodySize * 0.94, color: theme.faintInk, base: .italic)
        let attributed = NSMutableAttributedString(attributedString:
            Markup.attributed(text, style: style, footnotes: footnotes))
        attributed.addAttribute(.paragraphStyleCT,
                                value: ParagraphSpec(lineHeight: theme.bodySize * 1.34).make(),
                                range: NSRange(location: 0, length: attributed.length))
        y += 4
        flow(attributed, indentLeft: inset, minimumLines: 1)
        if let attribution {
            let line = NSAttributedString(string: "\u{2014} " + attribution, attributes: [
                .ctFont: Fonts.font(theme.bodyFamily, [], theme.bodySize * 0.86),
                .ctColor: theme.faintInk,
                .paragraphStyleCT: ParagraphSpec(align: .right,
                                                 lineHeight: theme.bodySize * 1.3).make(),
            ])
            flow(line, indentLeft: inset, spaceBefore: 1, minimumLines: 1)
        }
        y += 14
    }

    private func code(_ source: String, language: String?, caption: String?) {
        let lines = source.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        guard !lines.isEmpty else { return }

        // Shrink until the widest line fits, then hard-wrap whatever is still over.
        var size = theme.codeSize
        let padding: CGFloat = 8
        let available = theme.columnWidth - padding * 2
        var font = Fonts.font(theme.mono, [], size)
        while size > 6.0,
              lines.map({ Pen.width($0, font: font) }).max() ?? 0 > available {
            size -= 0.3
            font = Fonts.font(theme.mono, [], size)
        }
        let lineHeight = ceil(size * 1.42)

        if let caption {
            let label = NSMutableAttributedString(attributedString: Markup.attributed(
                caption, style: MarkupStyle(family: theme.furnitureFamily, mono: theme.mono,
                                            size: theme.captionSize, color: theme.faintInk,
                                            base: .bold)))
            label.addAttribute(.paragraphStyleCT,
                               value: ParagraphSpec(lineHeight: theme.captionSize * 1.3).make(),
                               range: NSRange(location: 0, length: label.length))
            y += 9
            if columnBottom - y < lineHeight * 4 { nextColumn() }
            flow(label, spaceAfter: 3, minimumLines: 1)
        } else {
            y += 8
        }

        var index = 0
        while index < lines.count {
            if columnBottom - y < lineHeight * 2 + padding * 2 { nextColumn() }
            let room = columnBottom - y - padding * 2
            let fits = max(Int(room / lineHeight), 1)
            let chunk = Array(lines[index..<min(index + fits, lines.count)])
            let boxHeight = CGFloat(chunk.count) * lineHeight + padding * 2
            let box = flip(x: columnLeft, top: y, width: theme.columnWidth, height: boxHeight)
            Pen.box(ctx, box, radius: 2, fill: theme.codeBackground, stroke: Ink.gray(0.88),
                    lineWidth: 0.4)
            if let language, index == 0 {
                Pen.text(ctx, language, font: Fonts.font(theme.furnitureFamily, [], size * 0.82),
                         color: Ink.gray(0.62),
                         at: CGPoint(x: box.maxX - 6, y: box.maxY - size * 0.95), align: .right)
            }
            for (offset, line) in chunk.enumerated() {
                let baseline = box.maxY - padding - lineHeight * CGFloat(offset) - size
                Pen.text(ctx, line, font: font, color: Ink.gray(0.16),
                         at: CGPoint(x: box.minX + padding, y: baseline))
            }
            y += boxHeight
            index += chunk.count
            if index < lines.count { y += 2 }
        }
        y += 10
    }

    private func list(_ items: [String], numbered: Bool) {
        y += 6
        let markerWidth: CGFloat = numbered ? 20 : 14
        for (index, item) in items.enumerated() {
            let attributed = NSMutableAttributedString(attributedString:
                Markup.attributed(item, style: bodyStyle, footnotes: footnotes))
            attributed.addAttribute(.paragraphStyleCT,
                                    value: ParagraphSpec(align: theme.justified ? .justified : .left,
                                                         lineHeight: theme.lineHeight,
                                                         spacingAfter: 2).make(),
                                    range: NSRange(location: 0, length: attributed.length))
            let marker = numbered ? "\(index + 1)." : "\u{2022}"
            var drawn = false
            flow(attributed, indentLeft: markerWidth, minimumLines: 1) { box in
                guard !drawn else { return }
                drawn = true
                Pen.text(self.ctx, marker,
                         font: Fonts.font(self.theme.bodyFamily, [], self.theme.bodySize),
                         color: self.theme.faintInk,
                         at: CGPoint(x: box.minX - markerWidth,
                                     y: box.maxY - self.theme.bodySize * 1.06))
            }
            y += 2
        }
        y += 7
    }

    private func callout(label: String, body: String) {
        let padding: CGFloat = 10
        let width = theme.columnWidth - padding * 2
        let labelText = NSMutableAttributedString(string: label.uppercased(), attributes: [
            .ctFont: Fonts.font(theme.furnitureFamily, .bold, theme.bodySize * 0.82),
            .ctColor: theme.accent,
            .paragraphStyleCT: ParagraphSpec(lineHeight: theme.bodySize * 1.1,
                                             spacingAfter: 4).make(),
        ])
        let bodyText = NSMutableAttributedString(attributedString:
            Markup.attributed(body, style: MarkupStyle(family: theme.bodyFamily, mono: theme.mono,
                                                       size: theme.bodySize * 0.94,
                                                       color: theme.ink),
                              footnotes: footnotes))
        bodyText.addAttribute(.paragraphStyleCT,
                              value: ParagraphSpec(lineHeight: theme.bodySize * 1.32).make(),
                              range: NSRange(location: 0, length: bodyText.length))

        let combined = NSMutableAttributedString(attributedString: labelText)
        combined.append(NSAttributedString(string: "\n"))
        combined.append(bodyText)

        let setter = CTFramesetterCreateWithAttributedString(combined)
        let size = CTFramesetterSuggestFrameSizeWithConstraints(
            setter, CFRange(location: 0, length: 0), nil,
            CGSize(width: width, height: .greatestFiniteMagnitude), nil)
        let boxHeight = ceil(size.height) + padding * 2

        y += 10
        if columnBottom - y < boxHeight, boxHeight < theme.textHeight * 0.9 { nextColumn() }
        let box = flip(x: columnLeft, top: y, width: theme.columnWidth,
                       height: min(boxHeight, columnBottom - y))
        Pen.box(ctx, box, radius: 3, fill: theme.calloutBackground, stroke: nil)
        Pen.line(ctx, from: CGPoint(x: box.minX + 0.8, y: box.minY),
                 to: CGPoint(x: box.minX + 0.8, y: box.maxY), color: theme.accent, width: 1.6)
        y += padding
        flow(combined, indentLeft: padding, indentRight: padding, minimumLines: 1)
        y += padding + 10
    }

    private func figure(_ art: Artwork, number: String, caption: String) {
        let width = theme.columnWidth
        let artHeight = min(art.height(for: width), theme.textHeight * 0.66)
        let captionText = NSMutableAttributedString(attributedString: Markup.attributed(
            "**\(number).** " + caption,
            style: MarkupStyle(family: theme.bodyFamily, mono: theme.mono,
                               size: theme.captionSize, color: theme.faintInk)))
        captionText.addAttribute(.paragraphStyleCT,
                                 value: ParagraphSpec(align: theme.columns > 1 ? .left : .center,
                                                      lineHeight: theme.captionSize * 1.32).make(),
                                 range: NSRange(location: 0, length: captionText.length))
        let captionSetter = CTFramesetterCreateWithAttributedString(captionText)
        let captionHeight = ceil(CTFramesetterSuggestFrameSizeWithConstraints(
            captionSetter, CFRange(location: 0, length: 0), nil,
            CGSize(width: width, height: .greatestFiniteMagnitude), nil).height)

        y += 12
        // A figure that just misses the foot of the column shrinks to fit
        // rather than leaving a third of the page white. Past a third off it
        // moves instead, because a diagram scaled that far stops being legible.
        var scale: CGFloat = 1
        let total = artHeight + captionHeight + 8
        if columnBottom - y < total {
            let room = columnBottom - y - captionHeight - 8
            if room >= artHeight * 0.62 {
                scale = room / artHeight
            } else {
                nextColumn()
            }
        }
        let drawnWidth = width * scale
        let drawnHeight = artHeight * scale
        art.draw(in: flip(x: columnLeft + (width - drawnWidth) / 2, top: y,
                          width: drawnWidth, height: drawnHeight),
                 ctx: ctx, theme: theme)
        y += drawnHeight + 7
        y += draw(captionText, at: y, width: width, x: columnLeft)
        y += 14
    }

    private func table(_ table: Table) {
        let padding: CGFloat = 5
        let rowHeight = ceil(theme.bodySize * 1.62)

        // Column widths from the widest cell, scaled to the measure.
        func cell(_ text: String, head: Bool) -> NSAttributedString {
            Markup.attributed(text, style: MarkupStyle(
                family: theme.bodyFamily, mono: theme.mono,
                size: theme.bodySize * (head ? 0.86 : 0.88),
                color: head ? theme.ink : Ink.gray(0.22),
                base: head ? .bold : [], monoSize: theme.codeSize))
        }

        var widths = table.headers.enumerated().map { index, header -> CGFloat in
            var widest = Pen.width(cell(header, head: true))
            for row in table.rows where index < row.count {
                widest = max(widest, Pen.width(cell(row[index], head: false)))
            }
            return widest + padding * 2
        }
        let sum = widths.reduce(0, +)
        if sum > 0 { widths = widths.map { $0 / sum * theme.columnWidth } }

        if let caption = table.caption {
            let text = NSMutableAttributedString(attributedString: Markup.attributed(
                [table.number, caption].compactMap { $0 }.joined(separator: ". "),
                style: MarkupStyle(family: theme.bodyFamily, mono: theme.mono,
                                   size: theme.captionSize, color: theme.faintInk)))
            text.addAttribute(.paragraphStyleCT,
                              value: ParagraphSpec(lineHeight: theme.captionSize * 1.3).make(),
                              range: NSRange(location: 0, length: text.length))
            y += 12
            if columnBottom - y < rowHeight * 3 { nextColumn() }
            flow(text, spaceAfter: 4, minimumLines: 1)
        } else {
            y += 12
        }

        func drawRow(_ cells: [String], head: Bool) {
            let top = y
            var x = columnLeft
            for (index, width) in widths.enumerated() {
                let content = index < cells.count ? cell(cells[index], head: head) : cell("", head: head)
                let align = head ? (index == 0 ? TextAlign.left : .right) : table.alignment(index)
                let baseline = theme.pageSize.height - top - rowHeight + theme.bodySize * 0.52
                let anchorX: CGFloat
                switch align {
                case .left: anchorX = x + padding
                case .center: anchorX = x + width / 2
                case .right: anchorX = x + width - padding
                }
                Pen.text(ctx, content, at: CGPoint(x: anchorX, y: baseline), align: align)
                x += width
            }
            y += rowHeight
            let ruleY = theme.pageSize.height - y
            Pen.line(ctx, from: CGPoint(x: columnLeft, y: ruleY),
                     to: CGPoint(x: columnLeft + theme.columnWidth, y: ruleY),
                     color: head ? Ink.gray(0.45) : Ink.gray(0.86), width: head ? 0.7 : 0.3)
        }

        if columnBottom - y < rowHeight * 3 { nextColumn() }
        Pen.line(ctx, from: CGPoint(x: columnLeft, y: theme.pageSize.height - y),
                 to: CGPoint(x: columnLeft + theme.columnWidth, y: theme.pageSize.height - y),
                 color: Ink.gray(0.45), width: 0.7)
        drawRow(table.headers, head: true)
        for row in table.rows {
            if columnBottom - y < rowHeight {
                nextColumn()
                drawRow(table.headers, head: true)
            }
            drawRow(row, head: false)
        }
        y += 13
    }

    private func formula(_ text: String, number: String?) {
        let numberWidth = number.map {
            Pen.width($0, font: Fonts.font(theme.bodyFamily, [], theme.bodySize * 0.9)) + 10
        } ?? 0

        // Shrink a long equation until it clears its own number rather than
        // setting the two on top of each other.
        var size = theme.bodySize * 1.06
        var attributed = NSMutableAttributedString()
        while true {
            let style = MarkupStyle(family: theme.serif, mono: theme.mono, size: size,
                                    color: theme.ink, base: .italic)
            attributed = NSMutableAttributedString(attributedString:
                Markup.attributed(text, style: style, footnotes: footnotes))
            let measured = CTLineGetTypographicBounds(
                CTLineCreateWithAttributedString(attributed), nil, nil, nil)
            if CGFloat(measured) <= theme.columnWidth - numberWidth * 2 || size <= theme.bodySize * 0.74 {
                break
            }
            size -= 0.4
        }
        attributed.addAttribute(.paragraphStyleCT,
                                value: ParagraphSpec(align: .center,
                                                     lineHeight: size * 1.7).make(),
                                range: NSRange(location: 0, length: attributed.length))
        y += 9
        var placed = false
        flow(attributed, indentRight: numberWidth, minimumLines: 1) { box in
            guard !placed, let number else { return }
            placed = true
            Pen.text(self.ctx, number,
                     font: Fonts.font(self.theme.bodyFamily, [], self.theme.bodySize * 0.9),
                     color: self.theme.faintInk,
                     at: CGPoint(x: self.columnLeft + self.theme.columnWidth,
                                 y: box.maxY - size * 1.25), align: .right)
        }
        y += 9
    }

    private func definitions(_ entries: [(String, String)]) {
        y += 8
        for (term, meaning) in entries {
            let text = NSMutableAttributedString(attributedString: Markup.attributed(
                "**\(term)** \u{2003}" + meaning, style: bodyStyle, footnotes: footnotes))
            text.addAttribute(.paragraphStyleCT,
                              value: ParagraphSpec(lineHeight: theme.lineHeight,
                                                   firstLineIndent: 0, headIndent: 15,
                                                   spacingAfter: 3).make(),
                              range: NSRange(location: 0, length: text.length))
            flow(text, minimumLines: 1)
        }
        y += 8
    }

    private func verse(_ lines: [String]) {
        y += 8
        let inset = theme.columnWidth * 0.10
        for line in lines {
            let text = NSMutableAttributedString(attributedString: Markup.attributed(
                line, style: MarkupStyle(family: theme.bodyFamily, mono: theme.mono,
                                         size: theme.bodySize * 0.95, color: theme.ink),
                footnotes: footnotes))
            text.addAttribute(.paragraphStyleCT,
                              value: ParagraphSpec(lineHeight: theme.bodySize * 1.38,
                                                   headIndent: 14).make(),
                              range: NSRange(location: 0, length: text.length))
            flow(text, indentLeft: inset, minimumLines: 1)
        }
        y += 10
    }

    private func ornament() {
        y += 10
        if columnBottom - y < 16 { nextColumn() }
        let centre = columnLeft + theme.columnWidth / 2
        let baseline = theme.pageSize.height - y - 4
        Pen.text(ctx, "\u{2042}", font: Fonts.font(theme.bodyFamily, [], theme.bodySize),
                 color: theme.faintInk, at: CGPoint(x: centre, y: baseline), align: .center)
        y += 18
    }
}

enum FixtureError: Error, CustomStringConvertible {
    case cannotWrite(URL)

    var description: String {
        switch self {
        case .cannotWrite(let url): "Could not open \(url.path) for writing"
        }
    }
}
