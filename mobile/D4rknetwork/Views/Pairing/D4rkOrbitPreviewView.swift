import SwiftUI

/// Pure SwiftUI Canvas renderer for a D4rkOrbit v1 glyph (used for branding/preview/testing).
struct D4rkOrbitGlyphView: View {
    let bits: [UInt8]
    var accentColor: Color = D4rkTheme.accent

    var body: some View {
        Canvas { ctx, size in
            let dim = min(size.width, size.height)
            let cx = size.width * 0.5
            let cy = size.height * 0.5
            let scale = dim * 0.44

            let bg = Color(hex: 0xFAF9F6)
            let ink = Color(hex: 0x0B0D17)

            ctx.fill(
                Path(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: dim * 0.05),
                with: .color(bg)
            )

            // Faint orbital tracks
            for r in D4rkOrbitCodec.ringRadii {
                let rPx = CGFloat(r) * scale
                let circle = Path(ellipseIn: CGRect(x: cx - rPx, y: cy - rPx, width: rPx * 2, height: rPx * 2))
                ctx.stroke(circle, with: .color(ink.opacity(0.07)), lineWidth: max(1, dim * 0.0015))
            }

            // 10 concentric orbital bit rings
            let arcWidth = CGFloat(0.044) * scale
            var bitIdx = 0
            for rIdx in 0..<D4rkOrbitCodec.ringRadii.count {
                let rPx = CGFloat(D4rkOrbitCodec.ringRadii[rIdx]) * scale
                let count = D4rkOrbitCodec.ringSectors[rIdx]
                let step = (2.0 * Double.pi) / Double(count)
                let halfArc = step * 0.31
                let stagger = (rIdx % 2 == 1) ? 0.5 : 0.0

                for s in 0..<count {
                    let bit = bitIdx < bits.count ? bits[bitIdx] : 0
                    bitIdx += 1
                    guard bit == 1 else { continue }
                    let theta = -Double.pi / 2.0 + (Double(s) + stagger) * step
                    var arc = Path()
                    arc.addArc(
                        center: CGPoint(x: cx, y: cy),
                        radius: rPx,
                        startAngle: .radians(theta - halfArc),
                        endAngle: .radians(theta + halfArc),
                        clockwise: false
                    )
                    ctx.stroke(arc, with: .color(ink), style: StrokeStyle(lineWidth: arcWidth, lineCap: .round))
                }
            }

            // Center hexagonal aperture
            let bezelR = CGFloat(0.155) * scale
            ctx.stroke(
                Path(ellipseIn: CGRect(x: cx - bezelR, y: cy - bezelR, width: bezelR * 2, height: bezelR * 2)),
                with: .color(ink),
                lineWidth: CGFloat(0.014) * scale
            )

            var hex = Path()
            let hexR = CGFloat(0.088) * scale
            for i in 0..<6 {
                let a = -Double.pi / 2.0 + Double(i) * Double.pi / 3.0
                let pt = CGPoint(x: cx + hexR * cos(a), y: cy + hexR * sin(a))
                if i == 0 { hex.move(to: pt) } else { hex.addLine(to: pt) }
            }
            hex.closeSubpath()
            ctx.fill(hex, with: .color(ink))

            let sparkR = CGFloat(0.022) * scale
            ctx.fill(
                Path(ellipseIn: CGRect(x: cx - sparkR, y: cy - sparkR, width: sparkR * 2, height: sparkR * 2)),
                with: .color(accentColor)
            )

            // 4 corner bullseye anchors
            let a = CGFloat(D4rkOrbitCodec.anchorCoord) * scale
            let corners = [
                CGPoint(x: cx - a, y: cy - a),
                CGPoint(x: cx + a, y: cy - a),
                CGPoint(x: cx + a, y: cy + a),
                CGPoint(x: cx - a, y: cy + a),
            ]
            let outerR = CGFloat(0.102) * scale
            let outerStroke = CGFloat(0.028) * scale
            let innerR = CGFloat(0.042) * scale
            for pt in corners {
                let outer = Path(ellipseIn: CGRect(x: pt.x - outerR, y: pt.y - outerR, width: outerR * 2, height: outerR * 2))
                ctx.fill(outer, with: .color(bg))
                ctx.stroke(outer, with: .color(ink), lineWidth: outerStroke)
                let inner = Path(ellipseIn: CGRect(x: pt.x - innerR, y: pt.y - innerR, width: innerR * 2, height: innerR * 2))
                ctx.fill(inner, with: .color(ink))
            }

            // 2 NW orientation beacon pips
            let pipR = CGFloat(0.036) * scale
            for pip in D4rkOrbitCodec.nwPips {
                let px = cx + CGFloat(pip.x) * scale
                let py = cy + CGFloat(pip.y) * scale
                var diamond = Path()
                diamond.move(to: CGPoint(x: px, y: py - pipR))
                diamond.addLine(to: CGPoint(x: px + pipR, y: py))
                diamond.addLine(to: CGPoint(x: px, y: py + pipR))
                diamond.addLine(to: CGPoint(x: px - pipR, y: py))
                diamond.closeSubpath()
                ctx.fill(diamond, with: .color(ink))
            }
        }
        .aspectRatio(1, contentMode: .fit)
    }
}
