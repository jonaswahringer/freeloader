import CoreGraphics
import CoreText
import Foundation

// Figure rendering. Vector cases draw straight into the PDF page so their
// labels stay selectable text; `.plate` and `.micrograph` build a bitmap first,
// which is what puts a real embedded image in the file.

extension Artwork {
    func draw(in rect: CGRect, ctx: CGContext, theme: Theme) {
        let style = ChartStyle(theme: theme)
        ctx.saveGState()
        // Nothing a figure draws may escape its own box — a fit line with a
        // steep slope will otherwise run clear off the page and through the
        // running head.
        ctx.clip(to: rect.insetBy(dx: -5, dy: -5))
        switch self {
        case .flow(let steps, let branches):
            Figures.flow(ctx, rect, style, steps: steps, branches: branches)
        case .layers(let rows, let caption):
            Figures.layers(ctx, rect, style, rows: rows, caption: caption)
        case .barChart(let title, let unit, let values):
            Figures.barChart(ctx, rect, style, title: title, unit: unit, values: values)
        case .lineChart(let title, let xLabels, let series):
            Figures.lineChart(ctx, rect, style, title: title, xLabels: xLabels, series: series)
        case .scatter(let title, let xLabel, let yLabel, let points, let fit):
            Figures.scatter(ctx, rect, style, title: title, xLabel: xLabel,
                            yLabel: yLabel, points: points, fit: fit)
        case .pie(let title, let slices):
            Figures.pie(ctx, rect, style, title: title, slices: slices)
        case .sequence(let actors, let messages):
            Figures.sequence(ctx, rect, style, actors: actors, messages: messages)
        case .stateMachine(let states, let transitions):
            Figures.stateMachine(ctx, rect, style, states: states, transitions: transitions)
        case .timeline(let events):
            Figures.timeline(ctx, rect, style, events: events)
        case .venn(let left, let right, let overlap):
            Figures.venn(ctx, rect, style, left: left, right: right, overlap: overlap)
        case .plate(let seed, let mood):
            Figures.image(ctx, rect, Raster.plate(seed: seed, mood: mood, width: rect.width,
                                                  height: rect.height))
        case .micrograph(let seed):
            Figures.micrograph(ctx, rect, style, seed: seed)
        case .heatmap(let title, let rowLabels, let colLabels, let values):
            Figures.heatmap(ctx, rect, style, title: title, rowLabels: rowLabels,
                            colLabels: colLabels, values: values)
        }
        ctx.restoreGState()
    }
}

enum Figures {
    /// Title sits on its own line above the plot; returns the rect left for data.
    private static func titled(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                               _ title: String) -> CGRect {
        guard !title.isEmpty else { return rect }
        Pen.text(ctx, title, font: style.title, color: Ink.textPrimary,
                 at: CGPoint(x: rect.minX, y: rect.maxY - 8.6))
        return CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height - 16)
    }

    // MARK: - Bar

    static func barChart(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                         title: String, unit: String, values: [(String, Double)]) {
        guard !values.isEmpty else { return }
        var area = titled(ctx, rect, style, title)
        if !unit.isEmpty {
            Pen.text(ctx, unit, font: style.tick, color: Ink.textMuted,
                     at: CGPoint(x: area.minX, y: area.maxY - 7))
            area = area.insetBy(dx: 0, dy: 0)
            area.size.height -= 11
        }

        let maxValue = values.map(\.1).max() ?? 1
        let minValue = min(0, values.map(\.1).min() ?? 0)
        let (ticks, lo, hi) = niceTicks(min: minValue, max: maxValue)
        let tickWidth = ticks.map { Pen.width(formatTick($0), font: style.tick) }.max() ?? 20
        let labelBand: CGFloat = 13
        let plot = CGRect(x: area.minX + tickWidth + 6, y: area.minY + labelBand,
                          width: area.width - tickWidth - 8, height: area.height - labelBand - 10)
        guard plot.height > 20 else { return }

        func y(_ v: Double) -> CGFloat {
            plot.minY + CGFloat((v - lo) / max(hi - lo, 0.000001)) * plot.height
        }

        for tick in ticks {
            let ty = y(tick)
            Pen.line(ctx, from: CGPoint(x: plot.minX, y: ty), to: CGPoint(x: plot.maxX, y: ty),
                     color: tick == 0 ? Ink.axis : Ink.grid, width: Mark.hairline)
            Pen.text(ctx, formatTick(tick), font: style.tick, color: Ink.textMuted,
                     at: CGPoint(x: plot.minX - 5, y: ty - 2.2), align: .right)
        }

        let slot = plot.width / CGFloat(values.count)
        let barWidth = min(Mark.barCap, slot * 0.58)
        for (index, entry) in values.enumerated() {
            let centre = plot.minX + slot * (CGFloat(index) + 0.5)
            let base = y(0)
            let top = y(entry.1)
            let bar = CGRect(x: centre - barWidth / 2, y: min(base, top),
                             width: barWidth, height: abs(top - base))
            Pen.bar(ctx, bar, color: Ink.series[0], vertical: entry.1 >= 0)
            Pen.text(ctx, formatTick(entry.1), font: style.label, color: Ink.textSecondary,
                     at: CGPoint(x: centre, y: max(base, top) + 3), align: .center)
            Pen.text(ctx, entry.0, font: style.tick, color: Ink.textSecondary,
                     at: CGPoint(x: centre, y: plot.minY - 9), align: .center)
        }
    }

    // MARK: - Line

    static func lineChart(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                          title: String, xLabels: [String], series: [(String, [Double])]) {
        guard !series.isEmpty, !xLabels.isEmpty else { return }
        var area = titled(ctx, rect, style, title)
        if series.count > 1 {
            Pen.legend(ctx, entries: series.enumerated().map { ($0.element.0, Ink.series[$0.offset % 4]) },
                       at: CGPoint(x: area.minX, y: area.maxY - 7), font: style.label)
            area.size.height -= 13
        }

        let all = series.flatMap(\.1)
        let (ticks, lo, hi) = niceTicks(min: all.min() ?? 0, max: all.max() ?? 1)
        let tickWidth = ticks.map { Pen.width(formatTick($0), font: style.tick) }.max() ?? 20
        // Room on the right for the end-of-line direct labels.
        let labelRoom = series.count > 1
            ? (series.map { Pen.width($0.0, font: style.label) }.max() ?? 0) + 8
            : 4
        let plot = CGRect(x: area.minX + tickWidth + 6, y: area.minY + 14,
                          width: area.width - tickWidth - 6 - labelRoom, height: area.height - 22)
        guard plot.height > 20, plot.width > 40 else { return }

        func y(_ v: Double) -> CGFloat {
            plot.minY + CGFloat((v - lo) / max(hi - lo, 0.000001)) * plot.height
        }
        func x(_ i: Int) -> CGFloat {
            xLabels.count == 1 ? plot.midX
                : plot.minX + plot.width * CGFloat(i) / CGFloat(xLabels.count - 1)
        }

        for tick in ticks {
            let ty = y(tick)
            Pen.line(ctx, from: CGPoint(x: plot.minX, y: ty), to: CGPoint(x: plot.maxX, y: ty),
                     color: Ink.grid, width: Mark.hairline)
            Pen.text(ctx, formatTick(tick), font: style.tick, color: Ink.textMuted,
                     at: CGPoint(x: plot.minX - 5, y: ty - 2.2), align: .right)
        }

        // Thin out x labels until they stop touching.
        let widest = xLabels.map { Pen.width($0, font: style.tick) }.max() ?? 10
        let stride = max(1, Int(ceil((widest + 6) / max(plot.width / CGFloat(max(xLabels.count - 1, 1)), 1))))
        for (index, label) in xLabels.enumerated() where index % stride == 0 {
            Pen.text(ctx, label, font: style.tick, color: Ink.textMuted,
                     at: CGPoint(x: x(index), y: plot.minY - 9), align: .center)
        }

        // End labels are the identity channel that survives photocopying, so
        // they must not sit on top of each other when two series finish close
        // together: nudge them apart, keeping their order.
        var labelY: [CGFloat] = series.map { y($0.1.last ?? lo) }
        let order = labelY.indices.sorted { labelY[$0] < labelY[$1] }
        for index in order.indices.dropFirst() {
            let above = order[index], below = order[index - 1]
            labelY[above] = max(labelY[above], labelY[below] + 8)
        }

        for (slot, entry) in series.enumerated() {
            let color = Ink.series[slot % Ink.series.count]
            ctx.saveGState()
            ctx.setStrokeColor(color)
            ctx.setLineWidth(Mark.line)
            ctx.setLineJoin(.round)
            ctx.setLineCap(.round)
            for (index, value) in entry.1.enumerated() {
                let point = CGPoint(x: x(index), y: y(value))
                if index == 0 { ctx.move(to: point) } else { ctx.addLine(to: point) }
            }
            ctx.strokePath()
            ctx.restoreGState()

            if let last = entry.1.last {
                let end = CGPoint(x: x(entry.1.count - 1), y: y(last))
                Pen.dot(ctx, at: end, radius: Mark.markerRadius - 0.6, color: color)
                if series.count > 1 {
                    Pen.text(ctx, entry.0, font: style.label, color: Ink.textSecondary,
                             at: CGPoint(x: end.x + 6, y: labelY[slot] - 2.4))
                }
            }
        }
    }

    // MARK: - Scatter

    static func scatter(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                        title: String, xLabel: String, yLabel: String,
                        points: [(Double, Double)], fit: Bool) {
        guard !points.isEmpty else { return }
        let area = titled(ctx, rect, style, title)
        let xs = points.map(\.0), ys = points.map(\.1)
        let (xTicks, xLo, xHi) = niceTicks(min: xs.min() ?? 0, max: xs.max() ?? 1, count: 5)
        let (yTicks, yLo, yHi) = niceTicks(min: ys.min() ?? 0, max: ys.max() ?? 1, count: 5)
        let tickWidth = yTicks.map { Pen.width(formatTick($0), font: style.tick) }.max() ?? 20
        let plot = CGRect(x: area.minX + tickWidth + 16, y: area.minY + 26,
                          width: area.width - tickWidth - 20, height: area.height - 32)
        guard plot.height > 20 else { return }

        func px(_ v: Double) -> CGFloat {
            plot.minX + CGFloat((v - xLo) / max(xHi - xLo, 0.000001)) * plot.width
        }
        func py(_ v: Double) -> CGFloat {
            plot.minY + CGFloat((v - yLo) / max(yHi - yLo, 0.000001)) * plot.height
        }

        for tick in yTicks {
            let ty = py(tick)
            Pen.line(ctx, from: CGPoint(x: plot.minX, y: ty), to: CGPoint(x: plot.maxX, y: ty),
                     color: Ink.grid, width: Mark.hairline)
            Pen.text(ctx, formatTick(tick), font: style.tick, color: Ink.textMuted,
                     at: CGPoint(x: plot.minX - 5, y: ty - 2.2), align: .right)
        }
        for tick in xTicks {
            Pen.text(ctx, formatTick(tick), font: style.tick, color: Ink.textMuted,
                     at: CGPoint(x: px(tick), y: plot.minY - 9), align: .center)
        }
        Pen.line(ctx, from: CGPoint(x: plot.minX, y: plot.minY),
                 to: CGPoint(x: plot.maxX, y: plot.minY), color: Ink.axis, width: Mark.hairline)

        if fit, points.count > 2 {
            let n = Double(points.count)
            let meanX = xs.reduce(0, +) / n, meanY = ys.reduce(0, +) / n
            let cov = zip(xs, ys).map { ($0 - meanX) * ($1 - meanY) }.reduce(0, +)
            let varX = xs.map { ($0 - meanX) * ($0 - meanX) }.reduce(0, +)
            if varX > 0 {
                let slope = cov / varX
                let intercept = meanY - slope * meanX
                ctx.saveGState()
                ctx.clip(to: plot.insetBy(dx: -1, dy: -1))
                Pen.line(ctx, from: CGPoint(x: px(xLo), y: py(slope * xLo + intercept)),
                         to: CGPoint(x: px(xHi), y: py(slope * xHi + intercept)),
                         color: Ink.textMuted, width: 1.0, dash: [3, 2.4])
                ctx.restoreGState()
            }
        }

        for point in points {
            Pen.dot(ctx, at: CGPoint(x: px(point.0), y: py(point.1)),
                    radius: 2.4, color: Ink.series[0])
        }

        Pen.text(ctx, xLabel, font: style.label, color: Ink.textSecondary,
                 at: CGPoint(x: plot.midX, y: area.minY + 4), align: .center)
        // The y label rides sideways up the left edge.
        ctx.saveGState()
        ctx.translateBy(x: area.minX + 6, y: plot.midY)
        ctx.rotate(by: .pi / 2)
        Pen.text(ctx, yLabel, font: style.label, color: Ink.textSecondary,
                 at: .zero, align: .center)
        ctx.restoreGState()
    }

    // MARK: - Pie

    static func pie(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                    title: String, slices: [(String, Double)]) {
        guard !slices.isEmpty else { return }
        let area = titled(ctx, rect, style, title)
        let total = slices.map(\.1).reduce(0, +)
        guard total > 0 else { return }
        let labelRoom = (slices.map { Pen.width("\($0.0) 00%", font: style.label) }.max() ?? 40)
        let radius = min(area.height / 2 - 6, (area.width - labelRoom * 2) / 2 - 4)
        guard radius > 12 else { return }
        let centre = CGPoint(x: area.midX, y: area.midY)

        var angle = CGFloat.pi / 2
        for (index, slice) in slices.enumerated() {
            let sweep = CGFloat(slice.1 / total) * .pi * 2
            let end = angle - sweep
            ctx.setFillColor(Ink.series[index % Ink.series.count])
            ctx.move(to: centre)
            ctx.addArc(center: centre, radius: radius, startAngle: angle, endAngle: end,
                       clockwise: true)
            ctx.closePath()
            ctx.fillPath()
            angle = end
        }

        // Surface gaps, drawn over the boundaries so touching slices separate.
        angle = .pi / 2
        for slice in slices {
            let sweep = CGFloat(slice.1 / total) * .pi * 2
            Pen.line(ctx, from: centre,
                     to: CGPoint(x: centre.x + cos(angle) * radius, y: centre.y + sin(angle) * radius),
                     color: Ink.surface, width: Mark.surfaceGap * 1.4)
            angle -= sweep
        }

        angle = .pi / 2
        for slice in slices {
            let sweep = CGFloat(slice.1 / total) * .pi * 2
            let mid = angle - sweep / 2
            let anchor = CGPoint(x: centre.x + cos(mid) * (radius + 7),
                                 y: centre.y + sin(mid) * (radius + 7))
            let onLeft = cos(mid) < 0
            let percent = Int((slice.1 / total * 100).rounded())
            Pen.text(ctx, "\(slice.0)  \(percent)%", font: style.label, color: Ink.textSecondary,
                     at: CGPoint(x: anchor.x, y: anchor.y - 2.4), align: onLeft ? .right : .left)
            angle -= sweep
        }
    }

    // MARK: - Heatmap

    static func heatmap(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                        title: String, rowLabels: [String], colLabels: [String],
                        values: [[Double]]) {
        guard !values.isEmpty, !colLabels.isEmpty else { return }
        let area = titled(ctx, rect, style, title)
        let rowWidth = (rowLabels.map { Pen.width($0, font: style.tick) }.max() ?? 30) + 6
        let headerHeight: CGFloat = 11
        let grid = CGRect(x: area.minX + rowWidth, y: area.minY + 12,
                          width: area.width - rowWidth, height: area.height - headerHeight - 12)
        guard grid.height > 10 else { return }

        let flat = values.flatMap { $0 }
        let lo = flat.min() ?? 0, hi = flat.max() ?? 1
        let cellWidth = grid.width / CGFloat(colLabels.count)
        let cellHeight = grid.height / CGFloat(values.count)

        for (column, label) in colLabels.enumerated() {
            Pen.text(ctx, label, font: style.tick, color: Ink.textMuted,
                     at: CGPoint(x: grid.minX + cellWidth * (CGFloat(column) + 0.5), y: grid.maxY + 4),
                     align: .center)
        }

        for (row, series) in values.enumerated() {
            let y = grid.maxY - cellHeight * CGFloat(row + 1)
            if row < rowLabels.count {
                Pen.text(ctx, rowLabels[row], font: style.tick, color: Ink.textMuted,
                         at: CGPoint(x: grid.minX - 5, y: y + cellHeight / 2 - 2.2), align: .right)
            }
            for (column, value) in series.enumerated() where column < colLabels.count {
                let t = CGFloat((value - lo) / max(hi - lo, 0.000001))
                let cell = CGRect(x: grid.minX + cellWidth * CGFloat(column) + Mark.surfaceGap / 2,
                                  y: y + Mark.surfaceGap / 2,
                                  width: cellWidth - Mark.surfaceGap,
                                  height: cellHeight - Mark.surfaceGap)
                ctx.setFillColor(Ink.sequential(t))
                ctx.fill(cell)
                if cellWidth > 22, cellHeight > 10 {
                    Pen.text(ctx, formatTick(value), font: style.tick,
                             color: t > 0.62 ? Ink.gray(0.98) : Ink.textPrimary,
                             at: CGPoint(x: cell.midX, y: cell.midY - 2.2), align: .center)
                }
            }
        }

        // Ramp key, so the reader can read magnitude off the fill.
        let key = CGRect(x: grid.minX, y: area.minY + 1, width: min(70, grid.width * 0.4), height: 4)
        let steps = 24
        for step in 0..<steps {
            ctx.setFillColor(Ink.sequential(CGFloat(step) / CGFloat(steps - 1)))
            ctx.fill(CGRect(x: key.minX + key.width * CGFloat(step) / CGFloat(steps),
                            y: key.minY, width: key.width / CGFloat(steps) + 0.4, height: key.height))
        }
        Pen.text(ctx, formatTick(lo), font: style.tick, color: Ink.textMuted,
                 at: CGPoint(x: key.minX, y: key.minY - 8))
        Pen.text(ctx, formatTick(hi), font: style.tick, color: Ink.textMuted,
                 at: CGPoint(x: key.maxX, y: key.minY - 8), align: .right)
    }

    // MARK: - Flow

    static func flow(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                     steps: [String], branches: [Int: String]) {
        guard !steps.isEmpty else { return }
        let hasBranches = !branches.isEmpty
        let columnWidth = hasBranches ? rect.width * 0.56 : min(rect.width, 260)
        let column = CGRect(x: rect.minX + (hasBranches ? 0 : (rect.width - columnWidth) / 2),
                            y: rect.minY, width: columnWidth, height: rect.height)
        let gap: CGFloat = 16
        let boxHeight = min(46, (rect.height - gap * CGFloat(steps.count - 1)) / CGFloat(steps.count))
        let stack = boxHeight * CGFloat(steps.count) + gap * CGFloat(steps.count - 1)
        let top = column.maxY - (rect.height - stack) / 2

        for (index, step) in steps.enumerated() {
            let y = top - (boxHeight + gap) * CGFloat(index) - boxHeight
            let box = CGRect(x: column.minX, y: y, width: column.width, height: boxHeight)
            let terminal = index == 0 || index == steps.count - 1
            Pen.box(ctx, box, radius: terminal ? boxHeight / 2 : Mark.cornerRadius,
                    fill: terminal ? Ink.panel : Ink.surface,
                    stroke: terminal ? Ink.axis : style.accent, lineWidth: terminal ? 0.7 : 1.0)
            Pen.wrapped(ctx, step, font: style.label, color: Ink.textPrimary,
                        in: box.insetBy(dx: 6, dy: 3))

            if index < steps.count - 1 {
                Pen.arrow(ctx, from: CGPoint(x: box.midX, y: box.minY),
                          to: CGPoint(x: box.midX, y: box.minY - gap + 1),
                          color: Ink.axis, width: 0.9)
            }
            if let branch = branches[index] {
                let side = CGRect(x: column.maxX + 26, y: y + boxHeight * 0.1,
                                  width: rect.maxX - column.maxX - 26, height: boxHeight * 0.8)
                if side.width > 30 {
                    Pen.box(ctx, side, fill: Ink.surface, stroke: Ink.grid, lineWidth: 0.8)
                    Pen.wrapped(ctx, branch, font: style.tick, color: Ink.textSecondary,
                                in: side.insetBy(dx: 4, dy: 2))
                    Pen.arrow(ctx, from: CGPoint(x: box.maxX, y: box.midY),
                              to: CGPoint(x: side.minX - 1, y: side.midY),
                              color: Ink.axis, width: 0.8, dash: [2.4, 2])
                }
            }
        }
    }

    // MARK: - Layers

    static func layers(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                       rows: [[String]], caption: String?) {
        guard !rows.isEmpty else { return }
        var area = rect
        if let caption {
            area.origin.y += 12
            area.size.height -= 12
        }
        var lowest = rect.maxY
        let gap: CGFloat = 7
        let rowHeight = min(40, (area.height - gap * CGFloat(rows.count - 1)) / CGFloat(rows.count))
        let stack = rowHeight * CGFloat(rows.count) + gap * CGFloat(rows.count - 1)
        let top = area.maxY
        for (index, row) in rows.enumerated() where !row.isEmpty {
            let y = top - (rowHeight + gap) * CGFloat(index) - rowHeight
            let cellWidth = (area.width - gap * CGFloat(row.count - 1)) / CGFloat(row.count)
            // Shade descends with depth, so the stack reads as a stack.
            let tint = Ink.sequential(0.10 + 0.5 * CGFloat(index) / CGFloat(max(rows.count - 1, 1)))
            for (column, cell) in row.enumerated() {  // one row of the stack
                let box = CGRect(x: area.minX + (cellWidth + gap) * CGFloat(column), y: y,
                                 width: cellWidth, height: rowHeight)
                Pen.box(ctx, box, fill: tint, stroke: Ink.gray(0.78), lineWidth: 0.6)
                Pen.wrapped(ctx, cell, font: style.label, color: Ink.textPrimary,
                            in: box.insetBy(dx: 5, dy: 3))
            }
            lowest = min(lowest, y)
        }
        if let caption {
            Pen.text(ctx, caption, font: style.tick, color: Ink.textMuted,
                     at: CGPoint(x: rect.midX, y: lowest - 11), align: .center)
        }
    }

    // MARK: - Sequence

    static func sequence(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                         actors: [String], messages: [(Int, Int, String)]) {
        guard actors.count > 1, !messages.isEmpty else { return }
        let headHeight: CGFloat = 16
        let slot = rect.width / CGFloat(actors.count)
        var lanes: [CGFloat] = []
        for (index, actor) in actors.enumerated() {
            let x = rect.minX + slot * (CGFloat(index) + 0.5)
            lanes.append(x)
            let head = CGRect(x: x - slot * 0.44, y: rect.maxY - headHeight,
                              width: slot * 0.88, height: headHeight)
            Pen.box(ctx, head, fill: Ink.panel, stroke: Ink.gray(0.75), lineWidth: 0.7)
            Pen.wrapped(ctx, actor, font: style.labelBold, color: Ink.textPrimary,
                        in: head.insetBy(dx: 3, dy: 2))
            Pen.line(ctx, from: CGPoint(x: x, y: rect.maxY - headHeight),
                     to: CGPoint(x: x, y: rect.minY), color: Ink.gray(0.78),
                     width: Mark.hairline, dash: [2.5, 2.5])
        }

        let top = rect.maxY - headHeight - 12
        let step = (top - rect.minY - 4) / CGFloat(messages.count)
        for (index, message) in messages.enumerated() {
            let y = top - step * CGFloat(index)
            let from = lanes[min(message.0, lanes.count - 1)]
            let to = lanes[min(message.1, lanes.count - 1)]
            if message.0 == message.1 {
                let loop = CGRect(x: from, y: y - step * 0.5, width: 16, height: step * 0.5)
                ctx.setStrokeColor(Ink.axis)
                ctx.setLineWidth(0.9)
                ctx.move(to: CGPoint(x: loop.minX, y: loop.maxY))
                ctx.addLine(to: CGPoint(x: loop.maxX, y: loop.maxY))
                ctx.addLine(to: CGPoint(x: loop.maxX, y: loop.minY))
                ctx.strokePath()
                Pen.arrow(ctx, from: CGPoint(x: loop.maxX, y: loop.minY),
                          to: CGPoint(x: loop.minX + 1, y: loop.minY), color: Ink.axis, width: 0.9)
                Pen.text(ctx, message.2, font: style.tick, color: Ink.textSecondary,
                         at: CGPoint(x: loop.maxX + 5, y: loop.midY - 2))
            } else {
                Pen.arrow(ctx, from: CGPoint(x: from, y: y), to: CGPoint(x: to, y: y),
                          color: Ink.axis, width: 0.9)
                Pen.text(ctx, message.2, font: style.tick, color: Ink.textSecondary,
                         at: CGPoint(x: (from + to) / 2, y: y + 3), align: .center)
            }
        }
    }

    // MARK: - State machine

    static func stateMachine(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                             states: [String], transitions: [(Int, Int, String)]) {
        guard !states.isEmpty else { return }
        let radius = min(rect.width, rect.height) * 0.34
        let centre = CGPoint(x: rect.midX, y: rect.midY)
        let nodeRadius = min(30, radius * 0.55)
        var positions: [CGPoint] = []
        for index in states.indices {
            let angle = .pi / 2 - CGFloat(index) / CGFloat(states.count) * .pi * 2
            positions.append(CGPoint(x: centre.x + cos(angle) * radius,
                                     y: centre.y + sin(angle) * radius))
        }

        for transition in transitions {
            guard transition.0 < positions.count, transition.1 < positions.count else { continue }
            let from = positions[transition.0], to = positions[transition.1]
            if transition.0 == transition.1 {
                let loop = CGRect(x: from.x - 9, y: from.y + nodeRadius - 2, width: 18, height: 15)
                ctx.setStrokeColor(Ink.axis)
                ctx.setLineWidth(0.9)
                ctx.addEllipse(in: loop)
                ctx.strokePath()
                Pen.text(ctx, transition.2, font: style.tick, color: Ink.textSecondary,
                         at: CGPoint(x: loop.midX, y: loop.maxY + 3), align: .center)
                continue
            }
            let angle = atan2(to.y - from.y, to.x - from.x)
            let normal = CGPoint(x: -sin(angle), y: cos(angle))
            // A pair of states with a transition each way gets two parallel
            // arrows rather than one drawn twice.
            let paired = transitions.contains { $0.0 == transition.1 && $0.1 == transition.0 }
            let shift: CGFloat = paired ? 4 : 0
            let start = CGPoint(x: from.x + cos(angle) * (nodeRadius + 1) + normal.x * shift,
                                y: from.y + sin(angle) * (nodeRadius + 1) + normal.y * shift)
            let end = CGPoint(x: to.x - cos(angle) * (nodeRadius + 2) + normal.x * shift,
                              y: to.y - sin(angle) * (nodeRadius + 2) + normal.y * shift)
            Pen.arrow(ctx, from: start, to: end, color: Ink.axis, width: 0.9)
            let mid = CGPoint(x: (start.x + end.x) / 2, y: (start.y + end.y) / 2)
            let label = CGPoint(x: mid.x + normal.x * 7, y: mid.y + normal.y * 7)
            let width = Pen.width(transition.2, font: style.tick)
            ctx.setFillColor(Ink.surface)
            ctx.fill(CGRect(x: label.x - width / 2 - 1.5, y: label.y - 3.4, width: width + 3, height: 8))
            Pen.text(ctx, transition.2, font: style.tick, color: Ink.textSecondary,
                     at: CGPoint(x: label.x, y: label.y - 2.2), align: .center)
        }

        for (index, state) in states.enumerated() {
            let point = positions[index]
            let box = CGRect(x: point.x - nodeRadius, y: point.y - nodeRadius,
                             width: nodeRadius * 2, height: nodeRadius * 2)
            ctx.setFillColor(Ink.surface)
            ctx.fillEllipse(in: box)
            ctx.setStrokeColor(index == 0 ? style.accent : Ink.gray(0.55))
            ctx.setLineWidth(index == 0 ? 1.4 : 0.9)
            ctx.strokeEllipse(in: box)
            Pen.wrapped(ctx, state, font: style.label, color: Ink.textPrimary,
                        in: box.insetBy(dx: 5, dy: 5))
        }
    }

    // MARK: - Timeline

    static func timeline(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                         events: [(String, String)]) {
        guard !events.isEmpty else { return }
        let dateWidth = (events.map { Pen.width($0.0, font: style.labelBold) }.max() ?? 30) + 8
        let spine = rect.minX + dateWidth + 6
        Pen.line(ctx, from: CGPoint(x: spine, y: rect.minY + 4), to: CGPoint(x: spine, y: rect.maxY - 4),
                 color: Ink.grid, width: 1.0)
        let step = rect.height / CGFloat(events.count)
        for (index, event) in events.enumerated() {
            let y = rect.maxY - step * (CGFloat(index) + 0.5)
            Pen.dot(ctx, at: CGPoint(x: spine, y: y), radius: 2.6, color: style.accent)
            Pen.text(ctx, event.0, font: style.labelBold, color: Ink.textPrimary,
                     at: CGPoint(x: spine - 9, y: y - 2.4), align: .right)
            Pen.wrapped(ctx, event.1, font: style.label, color: Ink.textSecondary,
                        in: CGRect(x: spine + 9, y: y - step / 2, width: rect.maxX - spine - 9,
                                   height: step),
                        align: .left)
        }
    }

    // MARK: - Venn

    static func venn(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle,
                     left: String, right: String, overlap: String) {
        let radius = min(rect.height * 0.40, rect.width * 0.30)
        let centre = CGPoint(x: rect.midX, y: rect.midY + 6)
        let offset = radius * 0.62
        let leftCircle = CGRect(x: centre.x - offset - radius, y: centre.y - radius,
                                width: radius * 2, height: radius * 2)
        let rightCircle = CGRect(x: centre.x + offset - radius, y: centre.y - radius,
                                 width: radius * 2, height: radius * 2)
        for (circle, slot) in [(leftCircle, 0), (rightCircle, 1)] {
            ctx.setFillColor(Ink.series[slot].copy(alpha: 0.18) ?? Ink.series[slot])
            ctx.fillEllipse(in: circle)
            ctx.setStrokeColor(Ink.series[slot])
            ctx.setLineWidth(1.0)
            ctx.strokeEllipse(in: circle)
        }
        Pen.wrapped(ctx, left, font: style.label, color: Ink.textPrimary,
                    in: CGRect(x: leftCircle.minX - 6, y: centre.y - 12,
                               width: radius * 1.1, height: 24))
        Pen.wrapped(ctx, right, font: style.label, color: Ink.textPrimary,
                    in: CGRect(x: rightCircle.maxX - radius * 1.1 + 6, y: centre.y - 12,
                               width: radius * 1.1, height: 24))
        Pen.wrapped(ctx, overlap, font: style.labelBold, color: Ink.textPrimary,
                    in: CGRect(x: centre.x - offset, y: centre.y - 14, width: offset * 2, height: 28))
    }

    // MARK: - Raster

    static func image(_ ctx: CGContext, _ rect: CGRect, _ image: CGImage?) {
        guard let image else { return }
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -1), blur: 3,
                      color: Ink.gray(0, 0.18))
        ctx.draw(image, in: rect)
        ctx.restoreGState()
    }

    static func micrograph(_ ctx: CGContext, _ rect: CGRect, _ style: ChartStyle, seed: UInt64) {
        image(ctx, rect, Raster.micrograph(seed: seed, width: rect.width, height: rect.height))
        // Scale bar, drawn in vector on top so it stays crisp.
        let barWidth = rect.width * 0.22
        let bar = CGRect(x: rect.maxX - barWidth - 10, y: rect.minY + 12, width: barWidth, height: 3)
        ctx.setFillColor(Ink.gray(1))
        ctx.fill(bar)
        Pen.text(ctx, "200 µm", font: style.tick, color: Ink.gray(1),
                 at: CGPoint(x: bar.midX, y: bar.minY - 8), align: .center)
    }
}
