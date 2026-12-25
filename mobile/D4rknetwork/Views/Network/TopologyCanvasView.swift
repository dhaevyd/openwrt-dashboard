import SwiftUI

/// Native SwiftUI Canvas network topology view inspired by `components/dashboard/topology-canvas.tsx`.
struct TopologyCanvasView: View {
    let overview: OverviewResponse?

    var body: some View {
        let routerName = overview?.board?.model ?? overview?.board?.hostname ?? "Router"
        let wanUp = overview?.wan?.up == true
        let wanIP = overview?.wan?.ipv4Address?.first?.address ?? "No WAN IP"
        let radios = overview?.wifi ?? []
        let activePorts = (overview?.portStatus ?? []).filter { $0.type == "lan" && $0.up && ($0.carrier ?? true) }
        let totalClients = overview?.hints?.count ?? 0
        let wifiCount = overview?.wifiClients?.count ?? 0
        let wiredCount = max(0, totalClients - wifiCount)

        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Live Network Map")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(D4rkTheme.foreground)
                Spacer()
                StatusPill(
                    text: "\(totalClients) ONLINE",
                    color: wanUp ? D4rkTheme.success : D4rkTheme.warning
                )
            }

            Canvas { ctx, size in
                let cx = size.width * 0.5
                let internetY: CGFloat = 38
                let routerY: CGFloat = size.height * 0.44
                let leafY: CGFloat = size.height - 44

                // Edge: Internet -> Router
                var wanPath = Path()
                wanPath.move(to: CGPoint(x: cx, y: internetY + 18))
                wanPath.addLine(to: CGPoint(x: cx, y: routerY - 24))
                ctx.stroke(
                    wanPath,
                    with: .color(wanUp ? D4rkTheme.success : D4rkTheme.danger),
                    style: StrokeStyle(lineWidth: 2.5, dash: wanUp ? [] : [5, 5])
                )

                // Branch destinations (Wired LAN + each Wi-Fi Radio)
                var branches: [(label: String, sub: String, color: Color)] = [
                    ("Wired LAN", "\(activePorts.count) ports • \(wiredCount) dev", D4rkTheme.accentSoft),
                ]
                for r in radios.prefix(2) {
                    branches.append((r.band ?? "Wi-Fi", r.ssid ?? "AP", D4rkTheme.cyan))
                }
                if branches.count == 1 {
                    branches.append(("Wi-Fi", "\(wifiCount) clients", D4rkTheme.cyan))
                }

                let spacing = size.width / CGFloat(branches.count + 1)
                for (idx, branch) in branches.enumerated() {
                    let bx = spacing * CGFloat(idx + 1)
                    var curve = Path()
                    curve.move(to: CGPoint(x: cx, y: routerY + 24))
                    curve.addCurve(
                        to: CGPoint(x: bx, y: leafY - 18),
                        control1: CGPoint(x: cx, y: (routerY + leafY) * 0.5),
                        control2: CGPoint(x: bx, y: (routerY + leafY) * 0.5)
                    )
                    ctx.stroke(curve, with: .color(branch.color.opacity(0.65)), lineWidth: 2)

                    // Leaf node circle
                    let leafRect = CGRect(x: bx - 16, y: leafY - 16, width: 32, height: 32)
                    ctx.fill(Path(ellipseIn: leafRect), with: .color(D4rkTheme.surface2))
                    ctx.stroke(Path(ellipseIn: leafRect), with: .color(branch.color), lineWidth: 2)

                    ctx.draw(
                        Text(branch.label).font(.system(size: 10, weight: .semibold)).foregroundStyle(D4rkTheme.foreground),
                        at: CGPoint(x: bx, y: leafY + 24)
                    )
                    ctx.draw(
                        Text(branch.sub).font(.system(size: 9, design: .monospaced)).foregroundStyle(D4rkTheme.muted),
                        at: CGPoint(x: bx, y: leafY + 36)
                    )
                }

                // Internet node
                let inetRect = CGRect(x: cx - 18, y: internetY - 18, width: 36, height: 36)
                ctx.fill(Path(ellipseIn: inetRect), with: .color(wanUp ? D4rkTheme.success.opacity(0.18) : D4rkTheme.danger.opacity(0.18)))
                ctx.stroke(Path(ellipseIn: inetRect), with: .color(wanUp ? D4rkTheme.success : D4rkTheme.danger), lineWidth: 2)
                ctx.draw(
                    Text("WAN").font(.system(size: 9, weight: .bold, design: .monospaced)).foregroundStyle(wanUp ? D4rkTheme.success : D4rkTheme.danger),
                    at: CGPoint(x: cx, y: internetY)
                )
                ctx.draw(
                    Text(wanIP).font(.system(size: 9, design: .monospaced)).foregroundStyle(D4rkTheme.muted),
                    at: CGPoint(x: cx + 76, y: internetY)
                )

                // Router core hexagon / pill
                let rRect = CGRect(x: cx - 64, y: routerY - 22, width: 128, height: 44)
                let rPath = Path(roundedRect: rRect, cornerRadius: 12)
                ctx.fill(rPath, with: .color(D4rkTheme.accent.opacity(0.2)))
                ctx.stroke(rPath, with: .color(D4rkTheme.accent), lineWidth: 2)
                ctx.draw(
                    Text(routerName.prefix(18)).font(.system(size: 11, weight: .bold)).foregroundStyle(D4rkTheme.foreground),
                    at: CGPoint(x: cx, y: routerY)
                )
            }
            .frame(height: 290)
        }
        .d4rkCard()
    }
}
