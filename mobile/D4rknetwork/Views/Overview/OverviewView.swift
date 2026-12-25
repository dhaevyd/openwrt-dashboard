import Charts
import SwiftUI

struct OverviewView: View {
    @EnvironmentObject private var appState: AppState

    @State private var overview: OverviewResponse?
    @State private var bandwidth: [BandwidthSample] = []
    @State private var latencyHistory: [(ts: Double, ms: Double)] = []
    @State private var pingTargets: [PingTarget] = []
    @State private var isp: ISPInfo?
    @State private var range: BandwidthRange = .live
    @State private var heroSlide = 0
    @State private var isLoading = true
    @State private var errorMessage: String?
    @State private var useDiagPingFallback = false

    var body: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()

                ScrollView {
                    VStack(spacing: 14) {
                        if let errorMessage {
                            errorBanner(errorMessage)
                        }

                        if let overview {
                            routerHeaderCard(overview)
                            heroCarouselCard(overview)
                            metricsGrid(overview)

                            if let isp, isp.isp != nil || isp.ip != nil {
                                ispCard(isp)
                            }

                            if let ports = overview.portStatus, !ports.isEmpty {
                                portsCard(ports)
                            }

                            if let radios = overview.wifi, !radios.isEmpty {
                                wifiCard(radios, clientCount: overview.wifiClients?.count ?? 0)
                            }
                        } else if isLoading {
                            ProgressView("Connecting to router...")
                                .tint(D4rkTheme.accent)
                                .padding(.top, 90)
                        }
                    }
                    .padding(16)
                }
                .refreshable {
                    await loadAll()
                }
            }
            .navigationTitle(appState.bootstrap?.serverName ?? appState.credentials?.serverName ?? "Overview")
            .navigationBarTitleDisplayMode(.inline)
            .task {
                await loadAll()
            }
            // Live auto-polling loop matching mobile web behavior (5s live / 15s historical)
            .task(id: range) {
                await pollBandwidthAndPing()
                while !Task.isCancelled {
                    let delaySec: UInt64 = (range == .live) ? 5 : 15
                    try? await Task.sleep(nanoseconds: delaySec * 1_000_000_000)
                    guard !Task.isCancelled else { break }
                    await pollBandwidthAndPing()
                }
            }
        }
    }

    private func loadAll() async {
        defer { isLoading = false }
        errorMessage = nil
        do {
            async let ov = appState.api.overview()
            async let ping = appState.api.pingTargets()
            async let ispReq = appState.api.ispInfo()
            let (ovRes, pingRes, ispRes) = try await (ov, try? ping, try? ispReq)
            overview = ovRes
            if let targets = pingRes?.targets { pingTargets = targets }
            if let ispRes { isp = ispRes }
            await pollBandwidthAndPing()
        } catch APIError.unauthorized {
            appState.unpair()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func pollBandwidthAndPing() async {
        if !useDiagPingFallback, let pingRes = try? await appState.api.pingTargets() {
            pingTargets = pingRes.targets
        } else {
            useDiagPingFallback = true
            let targets: [(name: String, host: String)] = [
                ("Cloudflare", "1.1.1.1"),
                ("Google", "8.8.8.8"),
                ("Quad9", "9.9.9.9"),
            ]
            var results: [PingTarget] = []
            await withTaskGroup(of: PingTarget.self) { group in
                for t in targets {
                    group.addTask {
                        let diag = try? await appState.api.runDiagnostic(tool: "ping", target: t.host)
                        let ms = diag.flatMap { Self.parseAvgPingMs(from: $0.output) }
                        return PingTarget(name: t.name, host: t.host, ms: ms, ok: ms != nil)
                    }
                }
                for await item in group {
                    results.append(item)
                }
            }
            let order = ["Cloudflare": 0, "Google": 1, "Quad9": 2]
            pingTargets = results.sorted { (order[$0.name] ?? 9) < (order[$1.name] ?? 9) }
        }

        let validMs = pingTargets.compactMap { $0.ok ? $0.ms : nil }
        let avgLat = validMs.isEmpty ? nil : validMs.reduce(0, +) / Double(validMs.count)
        if let avgLat {
            latencyHistory.append((ts: Date().timeIntervalSince1970, ms: avgLat))
            if latencyHistory.count > 40 {
                latencyHistory.removeFirst(latencyHistory.count - 40)
            }
        }
        if let bw = try? await appState.api.bandwidth(device: "br-lan", range: range, latencyMs: avgLat) {
            bandwidth = bw.samples
        }
    }

    private static func parseAvgPingMs(from output: String) -> Double? {
        // Matches BusyBox ("round-trip min/avg/max = 1.2/3.4/5.6 ms") and iputils ("rtt min/avg/max/mdev = ...")
        for line in output.split(separator: "\n") {
            let s = String(line)
            guard (s.contains("min/avg/max") || s.contains("round-trip")),
                  let eqIdx = s.firstIndex(of: "=") else { continue }
            let rhs = s[s.index(after: eqIdx)...].trimmingCharacters(in: .whitespaces)
            let slashParts = rhs.split(separator: "/")
            if slashParts.count >= 2 {
                let avgStr = slashParts[1].split(separator: " ").first.map(String.init) ?? String(slashParts[1])
                if let val = Double(avgStr) { return val }
            }
        }
        // Fallback: parse first "time=XX.X ms"
        if let range = output.range(of: #"time=([0-9]+(?:\.[0-9]+)?)"#, options: .regularExpression) {
            let match = output[range].replacingOccurrences(of: "time=", with: "")
            return Double(match)
        }
        return nil
    }

    // MARK: - Swipeable 3-Slide Hero Telemetry Carousel (inspired by MobileHeroCarousel)

    private func heroCarouselCard(_ ov: OverviewResponse) -> some View {
        let hasDNS = (ov.adguardEnabled == true && ov.agStats != nil) || (ov.piholeEnabled == true && ov.piholeStats != nil)
        let slideCount = hasDNS ? 3 : 2

        return VStack(spacing: 10) {
            // Range selector pills (Live / 1h / 6h / 24h / 1w / 1m)
            HStack(spacing: 6) {
                Text(heroSlide == 0 ? "Throughput" : (heroSlide == 1 ? "Avg Latency" : "DNS Activity"))
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(D4rkTheme.foreground)
                Spacer()
                if heroSlide < 2 {
                    HStack(spacing: 3) {
                        ForEach(BandwidthRange.allCases) { r in
                            Button {
                                range = r
                            } label: {
                                Text(r.label)
                                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 3)
                                    .background(range == r ? D4rkTheme.accent.opacity(0.22) : Color.clear)
                                    .foregroundStyle(range == r ? D4rkTheme.accentSoft : D4rkTheme.muted)
                                    .clipShape(Capsule())
                            }
                        }
                    }
                    .padding(2)
                    .background(D4rkTheme.background)
                    .clipShape(Capsule())
                }
            }

            TabView(selection: $heroSlide) {
                throughputSlide.tag(0)
                latencySlide.tag(1)
                if hasDNS {
                    dnsSlide(ov).tag(2)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .frame(height: 215)

            // Custom pagination dots matching mobile web carousel
            HStack(spacing: 6) {
                ForEach(0..<slideCount, id: \.self) { idx in
                    Capsule()
                        .fill(heroSlide == idx ? D4rkTheme.accent : D4rkTheme.muted.opacity(0.45))
                        .frame(width: heroSlide == idx ? 18 : 6, height: 6)
                        .animation(.easeInOut(duration: 0.2), value: heroSlide)
                        .onTapGesture { heroSlide = idx }
                }
            }
        }
        .d4rkCard(padding: 14)
    }

    private var throughputSlide: some View {
        VStack(alignment: .leading, spacing: 8) {
            if bandwidth.count < 2 {
                Text("Collecting live throughput...")
                    .font(.caption)
                    .foregroundStyle(D4rkTheme.muted)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                Chart {
                    ForEach(bandwidth) { pt in
                        AreaMark(
                            x: .value("Time", Date(timeIntervalSince1970: pt.ts)),
                            y: .value("RX", pt.rx * 8 / 1_000_000)
                        )
                        .foregroundStyle(
                            LinearGradient(
                                colors: [D4rkTheme.success.opacity(0.28), D4rkTheme.success.opacity(0.02)],
                                startPoint: .top, endPoint: .bottom
                            )
                        )
                        LineMark(
                            x: .value("Time", Date(timeIntervalSince1970: pt.ts)),
                            y: .value("RX", pt.rx * 8 / 1_000_000)
                        )
                        .foregroundStyle(D4rkTheme.success)
                        .lineStyle(StrokeStyle(lineWidth: 2))

                        LineMark(
                            x: .value("Time", Date(timeIntervalSince1970: pt.ts)),
                            y: .value("TX", pt.tx * 8 / 1_000_000)
                        )
                        .foregroundStyle(D4rkTheme.accent)
                        .lineStyle(StrokeStyle(lineWidth: 1.75))
                    }
                }
                .chartXAxis(.hidden)
                .chartYAxis {
                    AxisMarks(position: .leading) { val in
                        AxisValueLabel {
                            if let v = val.as(Double.self) {
                                Text(v >= 1 ? "\(Int(v))M" : String(format: "%.1fM", v))
                                    .font(.system(size: 9, design: .monospaced))
                                    .foregroundStyle(D4rkTheme.muted)
                            }
                        }
                    }
                }
            }

            Divider().overlay(D4rkTheme.border)
            HStack(spacing: 8) {
                let last = bandwidth.last
                legendPill(dot: D4rkTheme.success, label: "RX", value: last.map { ByteFormat.rate($0.rx) } ?? "—")
                legendPill(dot: D4rkTheme.accent, label: "TX", value: last.map { ByteFormat.rate($0.tx) } ?? "—")
                Spacer()
                Text("br-lan")
                    .font(.system(size: 10, design: .monospaced))
                    .foregroundStyle(D4rkTheme.muted)
            }
        }
    }

    private var latencySlide: some View {
        let serverSeries = bandwidth.compactMap { s -> (ts: Double, ms: Double)? in
            guard let ms = s.latencyMs else { return nil }
            return (s.ts, ms)
        }
        let series = serverSeries.count >= 2 ? serverSeries : latencyHistory

        return VStack(alignment: .leading, spacing: 8) {
            if series.count < 2 {
                VStack(spacing: 4) {
                    if let latest = latencyHistory.last?.ms {
                        Text(String(format: "%.1f ms", latest))
                            .font(.title2.weight(.bold).monospacedDigit())
                            .foregroundStyle(D4rkTheme.warning)
                        Text("Measuring next sample...")
                            .font(.caption2)
                            .foregroundStyle(D4rkTheme.muted)
                    } else {
                        Text("Collecting latency history...")
                            .font(.caption)
                            .foregroundStyle(D4rkTheme.muted)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                Chart {
                    ForEach(series, id: \.ts) { pt in
                        AreaMark(
                            x: .value("Time", Date(timeIntervalSince1970: pt.ts)),
                            y: .value("ms", pt.ms)
                        )
                        .foregroundStyle(
                            LinearGradient(
                                colors: [D4rkTheme.warning.opacity(0.28), D4rkTheme.warning.opacity(0.02)],
                                startPoint: .top, endPoint: .bottom
                            )
                        )
                        LineMark(
                            x: .value("Time", Date(timeIntervalSince1970: pt.ts)),
                            y: .value("ms", pt.ms)
                        )
                        .foregroundStyle(D4rkTheme.warning)
                        .lineStyle(StrokeStyle(lineWidth: 2))
                    }
                }
                .chartXAxis(.hidden)
                .chartYAxis {
                    AxisMarks(position: .leading) { val in
                        AxisValueLabel {
                            if let v = val.as(Double.self) {
                                Text("\(Int(v))ms")
                                    .font(.system(size: 9, design: .monospaced))
                                    .foregroundStyle(D4rkTheme.muted)
                            }
                        }
                    }
                }
            }

            Divider().overlay(D4rkTheme.border)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(pingTargets) { t in
                        let dot: Color = !t.ok || t.ms == nil ? D4rkTheme.danger : (t.ms! < 30 ? D4rkTheme.success : (t.ms! < 80 ? D4rkTheme.warning : D4rkTheme.danger))
                        let label = t.ok && t.ms != nil ? "\(Int(t.ms!.rounded())) ms" : "—"
                        legendPill(dot: dot, label: t.name, value: label)
                    }
                }
            }
        }
    }

    private func dnsSlide(_ ov: OverviewResponse) -> some View {
        let queries = ov.agStats?.dnsQueries ?? []
        let blocked = ov.agStats?.blockedFiltering ?? []
        let len = min(max(queries.count, blocked.count), 48)
        let points: [(idx: Int, allowed: Int, blocked: Int)] = (0..<len).map { i in
            let q = i < queries.count ? queries[queries.count - len + i] : 0
            let b = i < blocked.count ? blocked[blocked.count - len + i] : 0
            return (i, max(0, q - b), b)
        }
        let totalQ = ov.agStats?.numDnsQueries ?? ov.piholeStats?.totalQueries
        let totalB = ov.agStats?.numBlockedFiltering ?? ov.piholeStats?.blockedQueries
        let pct = ov.agStats.map { Int(($0.blockRatio * 100).rounded()) } ?? Int((ov.piholeStats?.blockedPct ?? 0).rounded())

        return VStack(alignment: .leading, spacing: 8) {
            if points.count >= 2 {
                Chart {
                    ForEach(points, id: \.idx) { pt in
                        AreaMark(
                            x: .value("Slot", pt.idx),
                            y: .value("Allowed", pt.allowed)
                        )
                        .foregroundStyle(D4rkTheme.success.opacity(0.28))
                        AreaMark(
                            x: .value("Slot", pt.idx),
                            y: .value("Blocked", pt.blocked)
                        )
                        .foregroundStyle(D4rkTheme.danger.opacity(0.35))
                    }
                }
                .chartXAxis(.hidden)
                .chartYAxis {
                    AxisMarks(position: .leading) { val in
                        AxisValueLabel {
                            if let v = val.as(Int.self) {
                                Text(ByteFormat.compactCount(v))
                                    .font(.system(size: 9, design: .monospaced))
                                    .foregroundStyle(D4rkTheme.muted)
                            }
                        }
                    }
                }
            } else {
                VStack(spacing: 4) {
                    Text("\(pct)% Blocked")
                        .font(.title2.weight(.bold).monospacedDigit())
                        .foregroundStyle(D4rkTheme.success)
                    Text("\(totalQ.map(ByteFormat.compactCount) ?? "0") queries • \(totalB.map(ByteFormat.compactCount) ?? "0") blocked")
                        .font(.caption)
                        .foregroundStyle(D4rkTheme.muted)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }

            Divider().overlay(D4rkTheme.border)
            HStack(spacing: 6) {
                legendPill(dot: D4rkTheme.success, label: "Queries", value: totalQ.map(ByteFormat.compactCount) ?? "—")
                legendPill(dot: D4rkTheme.danger, label: "Blocked", value: "\(pct)%")
                if let ms = ov.agStats?.avgMs {
                    legendPill(dot: D4rkTheme.warning, label: "Avg", value: String(format: "%.1fms", ms))
                }
                Spacer()
            }
        }
    }

    private func legendPill(dot: Color, label: String, value: String) -> some View {
        HStack(spacing: 4) {
            Circle().fill(dot).frame(width: 6, height: 6)
            Text(label)
                .font(.system(size: 10))
                .foregroundStyle(D4rkTheme.muted)
            Text(value)
                .font(.system(size: 10, weight: .semibold, design: .monospaced))
                .foregroundStyle(D4rkTheme.foreground)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(D4rkTheme.background)
        .overlay(Capsule().stroke(D4rkTheme.border, lineWidth: 1))
        .clipShape(Capsule())
    }

    // MARK: - Cards

    private func routerHeaderCard(_ ov: OverviewResponse) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text(ov.board?.model ?? ov.board?.hostname ?? "Router")
                        .font(.headline)
                        .foregroundStyle(D4rkTheme.foreground)
                    Text(ov.board?.release?.description ?? "Connected")
                        .font(.caption)
                        .foregroundStyle(D4rkTheme.muted)
                }
                Spacer()
                StatusPill(
                    text: (ov.wan?.up == true) ? "WAN UP" : "WAN DOWN",
                    color: (ov.wan?.up == true) ? D4rkTheme.success : D4rkTheme.danger
                )
            }

            Divider().overlay(D4rkTheme.border)

            HStack(spacing: 12) {
                statMini(title: "WAN IP", value: ov.wan?.ipv4Address?.first?.address ?? "—")
                statMini(title: "Uptime", value: ov.info?.uptime.map(ByteFormat.uptime) ?? "—")
                statMini(title: "Online", value: "\(ov.hints?.count ?? 0) devices")
            }
        }
        .d4rkCard()
    }

    private func ispCard(_ isp: ISPInfo) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "globe.americas.fill")
                .font(.title3)
                .foregroundStyle(D4rkTheme.cyan)
                .frame(width: 36, height: 36)
                .background(D4rkTheme.cyan.opacity(0.14))
                .clipShape(RoundedRectangle(cornerRadius: 10))

            VStack(alignment: .leading, spacing: 2) {
                Text(isp.isp ?? isp.org ?? "Upstream ISP")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(D4rkTheme.foreground)
                    .lineLimit(1)
                Text([isp.ip, isp.city, isp.country].compactMap { $0 }.joined(separator: " • "))
                    .font(.caption.monospaced())
                    .foregroundStyle(D4rkTheme.muted)
                    .lineLimit(1)
            }
            Spacer()
        }
        .d4rkCard(padding: 12)
    }

    private func metricsGrid(_ ov: OverviewResponse) -> some View {
        HStack(spacing: 12) {
            metricTile(
                title: "Memory",
                value: "\(Int((ov.memoryUsedFraction * 100).rounded()))%",
                icon: "memorychip",
                color: ov.memoryUsedFraction > 0.85 ? D4rkTheme.warning : D4rkTheme.accent
            )
            metricTile(
                title: "Load (1m)",
                value: ov.loadAverage1m.map { String(format: "%.2f", $0) } ?? "—",
                icon: "cpu",
                color: D4rkTheme.cyan
            )
            metricTile(
                title: "Temp",
                value: ov.temperatureCelsius.map { String(format: "%.0f°C", $0) } ?? "—",
                icon: "thermometer.medium",
                color: (ov.temperatureCelsius ?? 0) > 75 ? D4rkTheme.danger : D4rkTheme.success
            )
        }
    }

    private func metricTile(title: String, value: String, icon: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Image(systemName: icon)
                .font(.caption)
                .foregroundStyle(color)
            Text(value)
                .font(.title3.weight(.bold).monospacedDigit())
                .foregroundStyle(D4rkTheme.foreground)
            Text(title)
                .font(.caption2)
                .foregroundStyle(D4rkTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .d4rkCard(padding: 12)
    }

    private func portsCard(_ ports: [OverviewResponse.PortStatus]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Physical Ports")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(D4rkTheme.foreground)
            HStack(spacing: 8) {
                ForEach(ports) { port in
                    let active = port.up && (port.carrier ?? true)
                    VStack(spacing: 4) {
                        RoundedRectangle(cornerRadius: 6)
                            .fill(active ? D4rkTheme.success.opacity(0.2) : D4rkTheme.surface2)
                            .overlay(
                                RoundedRectangle(cornerRadius: 6)
                                    .stroke(active ? D4rkTheme.success : D4rkTheme.border, lineWidth: 1)
                            )
                            .frame(height: 28)
                            .overlay(
                                Image(systemName: "cable.connector")
                                    .font(.caption2)
                                    .foregroundStyle(active ? D4rkTheme.success : D4rkTheme.muted)
                            )
                        Text(port.name.uppercased())
                            .font(.system(size: 10, design: .monospaced))
                            .foregroundStyle(D4rkTheme.foreground)
                        Text(port.speed.map { "\($0)M" } ?? "—")
                            .font(.system(size: 9, design: .monospaced))
                            .foregroundStyle(D4rkTheme.muted)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
        }
        .d4rkCard()
    }

    private func wifiCard(_ radios: [OverviewResponse.WifiRadio], clientCount: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Wi-Fi Radios", systemImage: "wifi")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(D4rkTheme.foreground)
                Spacer()
                Text("\(clientCount) wireless")
                    .font(.caption)
                    .foregroundStyle(D4rkTheme.muted)
            }
            ForEach(radios) { radio in
                HStack(spacing: 10) {
                    Image(systemName: "wifi")
                        .font(.subheadline)
                        .foregroundStyle(D4rkTheme.cyan)
                        .frame(width: 28, height: 28)
                        .background(D4rkTheme.cyan.opacity(0.14))
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(radio.ssid ?? radio.dev ?? "SSID")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(D4rkTheme.foreground)
                        Text("\(radio.band ?? "Wi-Fi") • Ch \(radio.channel.map(String.init) ?? "—")")
                            .font(.caption)
                            .foregroundStyle(D4rkTheme.muted)
                    }
                    Spacer()
                    if let tx = radio.txpower {
                        Text("\(tx) dBm")
                            .font(.caption.monospaced())
                            .foregroundStyle(D4rkTheme.accentSoft)
                    }
                }
                .padding(.vertical, 2)
            }
        }
        .d4rkCard()
    }

    private func statMini(title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.caption2)
                .foregroundStyle(D4rkTheme.muted)
            Text(value)
                .font(.caption.monospaced().weight(.semibold))
                .foregroundStyle(D4rkTheme.foreground)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func errorBanner(_ message: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "wifi.exclamationmark")
                .foregroundStyle(D4rkTheme.warning)
            Text(message)
                .font(.caption)
                .foregroundStyle(D4rkTheme.warning)
            Spacer()
        }
        .padding(12)
        .background(D4rkTheme.warning.opacity(0.12))
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }
}
