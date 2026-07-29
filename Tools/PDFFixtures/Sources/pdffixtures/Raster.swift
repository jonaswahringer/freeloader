import CoreGraphics
import Foundation

// Procedural bitmaps. A test PDF that only contains vector art never exercises
// the image path — cover extraction, embedded-image handling, file size — so
// the plates here are real rasters, generated from a seed rather than shipped
// as assets and identical on every run.

enum Raster {
    /// Pixels per point. Enough that the plate still looks like a photograph
    /// when the page is zoomed, without bloating the file.
    private static let scale: CGFloat = 3

    private static func bitmap(width: CGFloat, height: CGFloat,
                               draw: (CGContext, CGSize) -> Void) -> CGImage? {
        let pixelWidth = max(Int(width * scale), 8)
        let pixelHeight = max(Int(height * scale), 8)
        guard let ctx = CGContext(data: nil, width: pixelWidth, height: pixelHeight,
                                  bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return nil }
        let size = CGSize(width: CGFloat(pixelWidth), height: CGFloat(pixelHeight))
        ctx.interpolationQuality = .high
        draw(ctx, size)
        return ctx.makeImage()
    }

    // MARK: - Landscape plate

    private struct Palette {
        var sky: [CGColor]
        var sun: CGColor?
        var sunHeight: CGFloat
        var ridges: [CGColor]
        var water: CGColor?
        var haze: CGColor
        var kind: Kind

        enum Kind { case hills, trees, skyline, rain }
    }

    private static func palette(_ mood: PlateMood) -> Palette {
        func c(_ hex: UInt32) -> CGColor { Ink.rgb(hex) }
        switch mood {
        case .dawn:
            return Palette(sky: [c(0x2E3B63), c(0xB6708A), c(0xF3B57E)], sun: c(0xFFE2B0),
                           sunHeight: 0.34, ridges: [c(0x6B5A72), c(0x4A3E56), c(0x2C2637)],
                           water: c(0xC98F79), haze: c(0xF6C9A0), kind: .hills)
        case .dusk:
            return Palette(sky: [c(0x101B3A), c(0x3B3A72), c(0xD97A45)], sun: c(0xFFC46B),
                           sunHeight: 0.28, ridges: [c(0x3A3352), c(0x261F38), c(0x14101F)],
                           water: c(0x8A5B4B), haze: c(0xE49A5E), kind: .hills)
        case .storm:
            return Palette(sky: [c(0x2B3138), c(0x545C64), c(0x8A9299)], sun: nil,
                           sunHeight: 0, ridges: [c(0x4A5058), c(0x343A41), c(0x1F2429)],
                           water: c(0x555E66), haze: c(0x9AA2A8), kind: .rain)
        case .forest:
            return Palette(sky: [c(0x9FB7A8), c(0xC9D6C4), c(0xE6EADF)], sun: nil,
                           sunHeight: 0, ridges: [c(0x516B57), c(0x35503E), c(0x1E3327)],
                           water: nil, haze: c(0xDCE4D8), kind: .trees)
        case .coast:
            return Palette(sky: [c(0x35618C), c(0x7FA6C4), c(0xCBDCE6)], sun: nil,
                           sunHeight: 0, ridges: [c(0x51697A), c(0x39505F), c(0x243441)],
                           water: c(0x4E7F9B), haze: c(0xC6DAE4), kind: .hills)
        case .city:
            return Palette(sky: [c(0x1B1E2B), c(0x3C3B4E), c(0x74657A)], sun: nil,
                           sunHeight: 0, ridges: [c(0x2E2E3D), c(0x22222E), c(0x15151D)],
                           water: nil, haze: c(0x8A7B8C), kind: .skyline)
        }
    }

    static func plate(seed: UInt64, mood: PlateMood, width: CGFloat, height: CGFloat) -> CGImage? {
        let colors = palette(mood)
        return bitmap(width: width, height: height) { ctx, size in
            var rng = SeededRandom(seed)
            let horizon = size.height * (colors.water == nil ? 0.34 : 0.42)

            // Sky.
            let space = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
            if let gradient = CGGradient(colorsSpace: space, colors: colors.sky as CFArray,
                                         locations: [0, 0.55, 1]) {
                ctx.saveGState()
                ctx.clip(to: CGRect(x: 0, y: horizon, width: size.width, height: size.height - horizon))
                ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: size.height),
                                       end: CGPoint(x: 0, y: horizon), options: [])
                ctx.restoreGState()
            }

            // Sun and its glow.
            if let sun = colors.sun {
                let centre = CGPoint(x: size.width * rng.range(0.24, 0.72),
                                     y: horizon + size.height * colors.sunHeight)
                let radius = size.width * 0.055
                if let glow = CGGradient(colorsSpace: space,
                                         colors: [sun.copy(alpha: 0.55) ?? sun,
                                                  sun.copy(alpha: 0) ?? sun] as CFArray,
                                         locations: [0, 1]) {
                    ctx.drawRadialGradient(glow, startCenter: centre, startRadius: radius * 0.6,
                                           endCenter: centre, endRadius: radius * 7, options: [])
                }
                ctx.setFillColor(sun)
                ctx.fillEllipse(in: CGRect(x: centre.x - radius, y: centre.y - radius,
                                           width: radius * 2, height: radius * 2))
            }

            // Cloud bands.
            let bands = colors.kind == .rain ? 9 : 5
            for _ in 0..<bands {
                let y = horizon + size.height * rng.range(0.10, 0.55)
                let bandHeight = size.height * rng.range(0.012, 0.05)
                let x = -size.width * 0.2 + rng.unit() * size.width * 0.6
                let bandWidth = size.width * rng.range(0.35, 0.95)
                ctx.setFillColor(colors.haze.copy(alpha: rng.range(0.10, 0.30)) ?? colors.haze)
                ctx.fillEllipse(in: CGRect(x: x, y: y, width: bandWidth, height: bandHeight))
            }

            // Water, with a smeared reflection of the sky above it.
            if let water = colors.water {
                ctx.setFillColor(water)
                ctx.fill(CGRect(x: 0, y: 0, width: size.width, height: horizon))
                for _ in 0..<Int(size.height / 3) {
                    let y = rng.unit() * horizon
                    let alpha = rng.range(0.04, 0.16) * (1 - y / horizon)
                    ctx.setFillColor(colors.haze.copy(alpha: alpha) ?? colors.haze)
                    let streak = size.width * rng.range(0.05, 0.5)
                    ctx.fill(CGRect(x: rng.unit() * size.width - streak / 2, y: y,
                                    width: streak, height: rng.range(0.6, 2.2) * scale))
                }
            }

            // Ridges, front to back, each one darker than the last.
            for (index, color) in colors.ridges.enumerated() {
                let depth = CGFloat(index)
                let base = horizon + size.height * (0.14 - depth * 0.05)
                let amplitude = size.height * (0.10 - depth * 0.02)
                switch colors.kind {
                case .hills, .rain:
                    ridge(ctx, size: size, base: base, amplitude: amplitude, color: color, rng: &rng)
                case .trees:
                    ridge(ctx, size: size, base: base, amplitude: amplitude * 0.6, color: color, rng: &rng)
                    treeLine(ctx, size: size, base: base, color: color, density: 0.9 - depth * 0.2, rng: &rng)
                case .skyline:
                    skyline(ctx, size: size, base: base, height: size.height * (0.30 - depth * 0.07),
                            color: color, lit: index == 0, rng: &rng)
                }
            }

            if colors.kind == .rain {
                for _ in 0..<Int(size.width / 2) {
                    let start = CGPoint(x: rng.unit() * size.width * 1.2 - size.width * 0.1,
                                        y: rng.unit() * size.height)
                    let length = size.height * rng.range(0.02, 0.07)
                    ctx.setStrokeColor(Ink.gray(0.92, rng.range(0.05, 0.22)))
                    ctx.setLineWidth(rng.range(0.5, 1.2) * scale * 0.5)
                    ctx.move(to: start)
                    ctx.addLine(to: CGPoint(x: start.x - length * 0.28, y: start.y - length))
                    ctx.strokePath()
                }
            }

            grain(ctx, size: size, rng: &rng, strength: 0.05)
            vignette(ctx, size: size, strength: 0.28)
        }
    }

    private static func ridge(_ ctx: CGContext, size: CGSize, base: CGFloat, amplitude: CGFloat,
                              color: CGColor, rng: inout SeededRandom) {
        let path = CGMutablePath()
        path.move(to: CGPoint(x: 0, y: 0))
        let phase1 = rng.range(0, .pi * 2), phase2 = rng.range(0, .pi * 2)
        let freq1 = rng.range(1.2, 2.6), freq2 = rng.range(3.5, 7.0)
        var x: CGFloat = 0
        while x <= size.width {
            let t = x / size.width
            let y = base
                + sin(t * freq1 * .pi * 2 + phase1) * amplitude
                + sin(t * freq2 * .pi * 2 + phase2) * amplitude * 0.28
            path.addLine(to: CGPoint(x: x, y: y))
            x += size.width / 90
        }
        path.addLine(to: CGPoint(x: size.width, y: 0))
        path.closeSubpath()
        ctx.setFillColor(color)
        ctx.addPath(path)
        ctx.fillPath()
    }

    private static func treeLine(_ ctx: CGContext, size: CGSize, base: CGFloat, color: CGColor,
                                 density: CGFloat, rng: inout SeededRandom) {
        ctx.setFillColor(color)
        var x: CGFloat = -10
        while x < size.width + 10 {
            let treeHeight = size.height * rng.range(0.03, 0.09) * max(density, 0.3)
            let treeWidth = treeHeight * rng.range(0.3, 0.5)
            let footY = base + rng.gauss() * size.height * 0.01
            ctx.move(to: CGPoint(x: x - treeWidth, y: footY))
            ctx.addLine(to: CGPoint(x: x, y: footY + treeHeight))
            ctx.addLine(to: CGPoint(x: x + treeWidth, y: footY))
            ctx.closePath()
            ctx.fillPath()
            x += treeWidth * rng.range(0.9, 1.8)
        }
    }

    private static func skyline(_ ctx: CGContext, size: CGSize, base: CGFloat, height: CGFloat,
                                color: CGColor, lit: Bool, rng: inout SeededRandom) {
        var x: CGFloat = -20
        while x < size.width + 20 {
            let blockWidth = size.width * rng.range(0.04, 0.11)
            let blockHeight = height * rng.range(0.35, 1.0)
            let block = CGRect(x: x, y: 0, width: blockWidth, height: base + blockHeight)
            ctx.setFillColor(color)
            ctx.fill(block)
            if lit {
                let columns = max(Int(blockWidth / (size.width * 0.014)), 1)
                let rows = max(Int(blockHeight / (size.height * 0.03)), 1)
                for column in 0..<columns {
                    for row in 0..<rows where rng.unit() < 0.34 {
                        let w = blockWidth / CGFloat(columns) * 0.42
                        let h = blockHeight / CGFloat(rows) * 0.34
                        ctx.setFillColor(Ink.rgb(0xF6D79A).copy(alpha: rng.range(0.35, 0.95))
                                         ?? Ink.gray(1))
                        ctx.fill(CGRect(x: block.minX + blockWidth / CGFloat(columns) * (CGFloat(column) + 0.3),
                                        y: base + blockHeight / CGFloat(rows) * (CGFloat(row) + 0.35),
                                        width: w, height: h))
                    }
                }
            }
            x += blockWidth * rng.range(1.02, 1.25)
        }
    }

    // MARK: - Micrograph

    static func micrograph(seed: UInt64, width: CGFloat, height: CGFloat) -> CGImage? {
        bitmap(width: width, height: height) { ctx, size in
            var rng = SeededRandom(seed &* 7919)
            ctx.setFillColor(Ink.gray(0.09))
            ctx.fill(CGRect(origin: .zero, size: size))
            let space = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()

            // Grains: soft discs of varying brightness, a few of them clustered.
            for _ in 0..<180 {
                let radius = size.width * rng.range(0.012, 0.075)
                let centre = CGPoint(x: rng.unit() * size.width, y: rng.unit() * size.height)
                let brightness = rng.range(0.28, 0.92)
                if let gradient = CGGradient(colorsSpace: space,
                                             colors: [Ink.gray(brightness, 0.85),
                                                      Ink.gray(brightness * 0.4, 0)] as CFArray,
                                             locations: [0, 1]) {
                    ctx.drawRadialGradient(gradient, startCenter: centre, startRadius: radius * 0.2,
                                           endCenter: centre, endRadius: radius, options: [])
                }
                if rng.unit() < 0.35 {
                    ctx.setStrokeColor(Ink.gray(min(brightness + 0.15, 1), 0.5))
                    ctx.setLineWidth(0.8 * scale)
                    ctx.strokeEllipse(in: CGRect(x: centre.x - radius * 0.55, y: centre.y - radius * 0.55,
                                                 width: radius * 1.1, height: radius * 1.1))
                }
            }

            // Fracture lines across the section.
            for _ in 0..<6 {
                var point = CGPoint(x: rng.unit() * size.width, y: rng.unit() * size.height)
                ctx.setStrokeColor(Ink.gray(0.75, rng.range(0.18, 0.45)))
                ctx.setLineWidth(rng.range(0.5, 1.6) * scale)
                ctx.move(to: point)
                for _ in 0..<12 {
                    point = CGPoint(x: point.x + rng.gauss() * size.width * 0.09,
                                    y: point.y + rng.gauss() * size.height * 0.09)
                    ctx.addLine(to: point)
                }
                ctx.strokePath()
            }

            grain(ctx, size: size, rng: &rng, strength: 0.16)
            vignette(ctx, size: size, strength: 0.45)
        }
    }

    // MARK: - Finishing

    private static func grain(_ ctx: CGContext, size: CGSize, rng: inout SeededRandom,
                              strength: CGFloat) {
        let count = Int(size.width * size.height / 900)
        for _ in 0..<count {
            let bright = rng.unit() < 0.5
            ctx.setFillColor(Ink.gray(bright ? 1 : 0, rng.unit() * strength))
            ctx.fill(CGRect(x: rng.unit() * size.width, y: rng.unit() * size.height,
                            width: scale * 0.7, height: scale * 0.7))
        }
    }

    private static func vignette(_ ctx: CGContext, size: CGSize, strength: CGFloat) {
        let space = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
        guard let gradient = CGGradient(colorsSpace: space,
                                        colors: [Ink.gray(0, 0), Ink.gray(0, strength)] as CFArray,
                                        locations: [0.55, 1]) else { return }
        let centre = CGPoint(x: size.width / 2, y: size.height / 2)
        ctx.drawRadialGradient(gradient, startCenter: centre, startRadius: 0,
                               endCenter: centre, endRadius: max(size.width, size.height) * 0.72,
                               options: [.drawsAfterEndLocation])
    }
}
