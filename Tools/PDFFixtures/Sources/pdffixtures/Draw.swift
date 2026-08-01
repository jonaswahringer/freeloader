import CoreGraphics
import CoreText
import Foundation

// Drawing primitives shared by the figure renderers. Everything works in the
// PDF context's native bottom-up space; the page renderer converts its
// top-down layout cursor into these rects before calling in.

enum Ink {
    static func rgb(_ hex: UInt32) -> CGColor {
        CGColor(red: CGFloat((hex >> 16) & 0xFF) / 255,
                green: CGFloat((hex >> 8) & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
    static func gray(_ v: CGFloat, _ a: CGFloat = 1) -> CGColor { CGColor(gray: v, alpha: a) }

    /// Categorical slots 1–4 of the validated default palette, in fixed order.
    /// Four is the cap that clears the all-pairs CVD and normal-vision floors,
    /// which is what scatter and small-multiple figures need; the two lighter
    /// slots sit under 3:1 on paper, so every figure using them also carries
    /// direct labels or a legend.
    static let series: [CGColor] = [rgb(0x2A78D6), rgb(0x008300), rgb(0xE87BA4), rgb(0xEDA100)]

    static let axis = gray(0.62)
    static let grid = gray(0.87)
    static let textPrimary = gray(0.13)
    static let textSecondary = gray(0.42)
    static let textMuted = gray(0.55)
    static let surface = gray(1.0)
    static let panel = gray(0.965)

    /// One-hue light→dark ramp for magnitude, stepped off the blue slot.
    static func sequential(_ t: CGFloat) -> CGColor {
        let clamped = min(max(t, 0), 1)
        // #EDF3FB → #10416F in sRGB, eased so the light end doesn't wash out.
        let e = pow(clamped, 0.85)
        return CGColor(red: 0.93 + (0.06 - 0.93) * e,
                       green: 0.95 + (0.26 - 0.95) * e,
                       blue: 0.98 + (0.44 - 0.98) * e, alpha: 1)
    }
}

/// Print translations of the mark specs (which are written in CSS pixels):
/// 1pt ≈ 1.33px, so a 2px line becomes 1.5pt and an 8px marker becomes r 3.
enum Mark {
    static let line: CGFloat = 1.5
    static let hairline: CGFloat = 0.5
    static let markerRadius: CGFloat = 3.0
    static let surfaceGap: CGFloat = 1.5
    static let barCap: CGFloat = 18
    static let cornerRadius: CGFloat = 3
}

struct ChartStyle {
    var label: CTFont
    var labelBold: CTFont
    var tick: CTFont
    var title: CTFont
    var accent: CGColor

    init(theme: Theme) {
        title = Fonts.font(theme.sans, .bold, 8.6)
        labelBold = Fonts.font(theme.sans, .bold, 7.2)
        label = Fonts.font(theme.sans, [], 7.2)
        tick = Fonts.font(theme.sans, [], 6.6)
        accent = theme.accent
    }
}

enum Pen {
    // MARK: Text

    @discardableResult
    static func text(_ ctx: CGContext, _ string: String, font: CTFont,
                     color: CGColor = Ink.textPrimary, at point: CGPoint,
                     align: TextAlign = .left) -> CGFloat {
        guard !string.isEmpty else { return 0 }
        let attributed = NSAttributedString(string: string, attributes: [
            .ctFont: font,
            .ctColor: color,
        ])
        let line = CTLineCreateWithAttributedString(attributed)
        let width = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
        let x: CGFloat
        switch align {
        case .left: x = point.x
        case .center: x = point.x - width / 2
        case .right: x = point.x - width
        }
        ctx.textPosition = CGPoint(x: x, y: point.y)
        CTLineDraw(line, ctx)
        return width
    }

    /// The same, for text that already carries its own runs — table cells with
    /// superscripts, say.
    @discardableResult
    static func text(_ ctx: CGContext, _ attributed: NSAttributedString,
                     at point: CGPoint, align: TextAlign = .left) -> CGFloat {
        guard attributed.length > 0 else { return 0 }
        let line = CTLineCreateWithAttributedString(attributed)
        let width = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
        let x: CGFloat
        switch align {
        case .left: x = point.x
        case .center: x = point.x - width / 2
        case .right: x = point.x - width
        }
        ctx.textPosition = CGPoint(x: x, y: point.y)
        CTLineDraw(line, ctx)
        return width
    }

    static func width(_ attributed: NSAttributedString) -> CGFloat {
        guard attributed.length > 0 else { return 0 }
        return CGFloat(CTLineGetTypographicBounds(
            CTLineCreateWithAttributedString(attributed), nil, nil, nil))
    }

    static func width(_ string: String, font: CTFont) -> CGFloat {
        guard !string.isEmpty else { return 0 }
        let attributed = NSAttributedString(string: string, attributes: [
            .ctFont: font,
        ])
        return CGFloat(CTLineGetTypographicBounds(CTLineCreateWithAttributedString(attributed), nil, nil, nil))
    }

    /// Wraps `string` inside `rect`, vertically centred, clipping nothing: the
    /// caller sized the box, so an overlong label shrinks a step rather than
    /// spilling over the border.
    static func wrapped(_ ctx: CGContext, _ string: String, font: CTFont,
                        color: CGColor = Ink.textPrimary, in rect: CGRect,
                        align: TextAlign = .center) {
        var size = CTFontGetSize(font)
        var used = CGSize.zero
        var attributed = NSAttributedString()
        var trials = 0
        repeat {
            let scaled = CTFontCreateCopyWithAttributes(font, size, nil, nil)
            let style = ParagraphSpec(align: align == .center ? .center : .left,
                                      lineHeight: size * 1.22).make()
            attributed = NSAttributedString(string: string, attributes: [
                .ctFont: scaled,
                .paragraphStyleCT: style,
                .ctColor: color,
            ])
            let setter = CTFramesetterCreateWithAttributedString(attributed)
            used = CTFramesetterSuggestFrameSizeWithConstraints(
                setter, CFRange(location: 0, length: 0), nil,
                CGSize(width: rect.width - 4, height: .greatestFiniteMagnitude), nil)
            if used.height <= rect.height || size <= 5 { break }
            size -= 0.5
            trials += 1
        } while trials < 8

        let setter = CTFramesetterCreateWithAttributedString(attributed)
        let boxHeight = min(used.height, rect.height)
        let box = CGRect(x: rect.minX + 2, y: rect.midY - boxHeight / 2,
                         width: rect.width - 4, height: boxHeight)
        let path = CGPath(rect: box, transform: nil)
        let frame = CTFramesetterCreateFrame(setter, CFRange(location: 0, length: 0), path, nil)
        CTFrameDraw(frame, ctx)
    }

    // MARK: Shapes

    static func box(_ ctx: CGContext, _ rect: CGRect, radius: CGFloat = Mark.cornerRadius,
                    fill: CGColor? = nil, stroke: CGColor? = nil, lineWidth: CGFloat = 0.8) {
        let path = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
        if let fill {
            ctx.setFillColor(fill)
            ctx.addPath(path)
            ctx.fillPath()
        }
        if let stroke {
            ctx.setStrokeColor(stroke)
            ctx.setLineWidth(lineWidth)
            ctx.addPath(path)
            ctx.strokePath()
        }
    }

    /// A bar with its data-end rounded and its baseline end square.
    static func bar(_ ctx: CGContext, _ rect: CGRect, color: CGColor, vertical: Bool = true) {
        let r = min(Mark.cornerRadius + 1, rect.width / 2, rect.height / 2)
        let path = CGMutablePath()
        if vertical {
            path.move(to: CGPoint(x: rect.minX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY - r))
            path.addQuadCurve(to: CGPoint(x: rect.minX + r, y: rect.maxY),
                              control: CGPoint(x: rect.minX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.maxX - r, y: rect.maxY))
            path.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.maxY - r),
                              control: CGPoint(x: rect.maxX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
        } else {
            path.move(to: CGPoint(x: rect.minX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX - r, y: rect.minY))
            path.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY + r),
                              control: CGPoint(x: rect.maxX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - r))
            path.addQuadCurve(to: CGPoint(x: rect.maxX - r, y: rect.maxY),
                              control: CGPoint(x: rect.maxX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
        }
        path.closeSubpath()
        ctx.setFillColor(color)
        ctx.addPath(path)
        ctx.fillPath()
    }

    static func line(_ ctx: CGContext, from: CGPoint, to: CGPoint, color: CGColor,
                     width: CGFloat = Mark.hairline, dash: [CGFloat]? = nil) {
        ctx.saveGState()
        ctx.setStrokeColor(color)
        ctx.setLineWidth(width)
        if let dash { ctx.setLineDash(phase: 0, lengths: dash) }
        ctx.move(to: from)
        ctx.addLine(to: to)
        ctx.strokePath()
        ctx.restoreGState()
    }

    /// A marker with the 2px surface ring, so overlapping dots stay countable.
    static func dot(_ ctx: CGContext, at point: CGPoint, radius: CGFloat = Mark.markerRadius,
                    color: CGColor, ring: Bool = true) {
        if ring {
            ctx.setFillColor(Ink.surface)
            ctx.fillEllipse(in: CGRect(x: point.x - radius - Mark.surfaceGap,
                                       y: point.y - radius - Mark.surfaceGap,
                                       width: (radius + Mark.surfaceGap) * 2,
                                       height: (radius + Mark.surfaceGap) * 2))
        }
        ctx.setFillColor(color)
        ctx.fillEllipse(in: CGRect(x: point.x - radius, y: point.y - radius,
                                   width: radius * 2, height: radius * 2))
    }

    static func arrow(_ ctx: CGContext, from: CGPoint, to: CGPoint, color: CGColor,
                      width: CGFloat = 0.9, head: CGFloat = 4, dash: [CGFloat]? = nil) {
        let angle = atan2(to.y - from.y, to.x - from.x)
        let tip = to
        let shaftEnd = CGPoint(x: to.x - cos(angle) * head * 0.8, y: to.y - sin(angle) * head * 0.8)
        line(ctx, from: from, to: shaftEnd, color: color, width: width, dash: dash)
        ctx.setFillColor(color)
        ctx.move(to: tip)
        ctx.addLine(to: CGPoint(x: tip.x - cos(angle - 0.38) * head,
                                y: tip.y - sin(angle - 0.38) * head))
        ctx.addLine(to: CGPoint(x: tip.x - cos(angle + 0.38) * head,
                                y: tip.y - sin(angle + 0.38) * head))
        ctx.closePath()
        ctx.fillPath()
    }

    /// Legend row: a swatch plus its label in text ink, never coloured text.
    static func legend(_ ctx: CGContext, entries: [(String, CGColor)], at point: CGPoint,
                       font: CTFont, gap: CGFloat = 12) {
        var x = point.x
        for (label, color) in entries {
            let swatch = CGRect(x: x, y: point.y + 0.5, width: 7, height: 3)
            box(ctx, swatch, radius: 1.5, fill: color)
            x += 10
            x += text(ctx, label, font: font, color: Ink.textSecondary, at: CGPoint(x: x, y: point.y))
            x += gap
        }
    }
}

/// Deterministic noise so a given seed always draws the same plate — a fixture
/// that changed every run would be useless for diffing importer output.
struct SeededRandom {
    private var state: UInt64

    init(_ seed: UInt64) { state = seed &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407 }

    mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }

    mutating func unit() -> CGFloat { CGFloat(next() % 1_000_000) / 1_000_000 }
    mutating func range(_ lo: CGFloat, _ hi: CGFloat) -> CGFloat { lo + unit() * (hi - lo) }
    /// Roughly normal, via the mean of four uniforms.
    mutating func gauss() -> CGFloat { (unit() + unit() + unit() + unit() - 2) * 0.8 }
}

/// Clean axis ticks — 1/2/5 × 10ⁿ — so a chart never labels 0, 3.7, 7.4.
func niceTicks(min lo: Double, max hi: Double, count: Int = 5) -> (ticks: [Double], lo: Double, hi: Double) {
    guard hi > lo else { return ([lo], lo, lo + 1) }
    let raw = (hi - lo) / Double(max(count, 2))
    let magnitude = pow(10, floor(log10(raw)))
    let normalized = raw / magnitude
    let step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude
    let start = (lo / step).rounded(.down) * step
    let end = (hi / step).rounded(.up) * step
    var ticks: [Double] = []
    var v = start
    while v <= end + step * 0.001 {
        ticks.append(abs(v) < step * 1e-6 ? 0 : v)
        v += step
    }
    return (ticks, start, end)
}

func formatTick(_ v: Double) -> String {
    if v == v.rounded() && abs(v) < 1e9 {
        let n = Int(v.rounded())
        if abs(n) >= 10000 {
            let formatter = NumberFormatter()
            formatter.numberStyle = .decimal
            formatter.groupingSeparator = ","
            return formatter.string(from: NSNumber(value: n)) ?? "\(n)"
        }
        return "\(n)"
    }
    let magnitude = abs(v)
    let decimals = magnitude < 0.1 ? 3 : magnitude < 1 ? 2 : magnitude < 10 ? 2 : 1
    return String(format: "%.\(decimals)f", v)
}
