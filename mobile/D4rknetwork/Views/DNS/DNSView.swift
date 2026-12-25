import SwiftUI

struct AdGuardContentView: View {
    @EnvironmentObject private var appState: AppState

    @State private var adguard: AdGuardStatsResponse?
    @State private var isLoading = true
    @State private var toggling = false
    @State private var errorMessage: String?

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                if let errorMessage {
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundStyle(D4rkTheme.warning)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .d4rkCard(padding: 12)
                }

                if let ag = adguard, ag.configured && ag.enabled {
                    let protectionOn = ag.status?.protectionEnabled ?? false
                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("AdGuard Home")
                                    .font(.headline)
                                    .foregroundStyle(D4rkTheme.foreground)
                                Text(ag.status?.version.map { "v\($0)" } ?? "DNS Filtering")
                                    .font(.caption)
                                    .foregroundStyle(D4rkTheme.muted)
                            }
                            Spacer()
                            Toggle("", isOn: Binding(
                                get: { protectionOn },
                                set: { next in Task { await setProtection(next) } }
                            ))
                            .labelsHidden()
                            .disabled(toggling)
                        }

                        if let stats = ag.stats {
                            HStack(spacing: 10) {
                                dnsTile(title: "Queries", value: ByteFormat.compactCount(stats.numDnsQueries ?? 0), color: D4rkTheme.cyan)
                                dnsTile(title: "Blocked", value: ByteFormat.compactCount(stats.numBlockedFiltering ?? 0), color: D4rkTheme.danger)
                                dnsTile(title: "Rate", value: String(format: "%.1f%%", stats.blockRatio * 100), color: D4rkTheme.success)
                            }
                        }
                    }
                    .d4rkCard()

                    if let topBlocked = ag.stats?.topBlockedDomains, !topBlocked.isEmpty {
                        domainListCard(title: "Top Blocked Domains", items: topBlocked, valueColor: D4rkTheme.danger)
                    }
                    if let topQueried = ag.stats?.topQueriedDomains, !topQueried.isEmpty {
                        domainListCard(title: "Top Queried Domains", items: topQueried, valueColor: D4rkTheme.cyan)
                    }
                } else if isLoading {
                    ProgressView("Loading AdGuard Home...")
                        .tint(D4rkTheme.accent)
                        .padding(.top, 80)
                } else {
                    emptyDNSCard(name: "AdGuard Home")
                }
            }
            .padding(16)
        }
        .refreshable { await load() }
        .task { await load() }
    }

    private func domainListCard(title: String, items: [[String: Int]], valueColor: Color) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(D4rkTheme.foreground)
            ForEach(items.prefix(10).indices, id: \.self) { idx in
                if let (domain, count) = items[idx].first {
                    HStack {
                        Text(domain)
                            .font(.caption.monospaced())
                            .foregroundStyle(D4rkTheme.foreground)
                            .lineLimit(1)
                        Spacer()
                        Text("\(count)")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(valueColor)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
        .d4rkCard()
    }

    private func load() async {
        defer { isLoading = false }
        errorMessage = nil
        do {
            adguard = try await appState.api.adguardStats()
        } catch APIError.unauthorized {
            appState.unpair()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func setProtection(_ enabled: Bool) async {
        toggling = true
        defer { toggling = false }
        do {
            try await appState.api.toggleAdguardProtection(enabled: enabled)
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

struct PiholeContentView: View {
    @EnvironmentObject private var appState: AppState

    @State private var pihole: PiholeResponse?
    @State private var isLoading = true
    @State private var toggling = false
    @State private var errorMessage: String?

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                if let errorMessage {
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundStyle(D4rkTheme.warning)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .d4rkCard(padding: 12)
                }

                if let ph = pihole, ph.enabled == true && ph.configured == true {
                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("Pi-hole")
                                    .font(.headline)
                                    .foregroundStyle(D4rkTheme.foreground)
                                Text("\(ByteFormat.compactCount(ph.domainsBlocked ?? 0)) gravity domains • \(ph.clientsActive ?? 0) clients")
                                    .font(.caption)
                                    .foregroundStyle(D4rkTheme.muted)
                            }
                            Spacer()
                            Toggle("", isOn: Binding(
                                get: { ph.blocking ?? false },
                                set: { next in Task { await setBlocking(next) } }
                            ))
                            .labelsHidden()
                            .disabled(toggling)
                        }

                        HStack(spacing: 10) {
                            dnsTile(title: "Queries", value: ByteFormat.compactCount(ph.totalQueries ?? 0), color: D4rkTheme.cyan)
                            dnsTile(title: "Blocked", value: ByteFormat.compactCount(ph.blockedQueries ?? 0), color: D4rkTheme.danger)
                            dnsTile(title: "Rate", value: String(format: "%.1f%%", ph.blockedPct ?? 0), color: D4rkTheme.success)
                        }
                    }
                    .d4rkCard()

                    if let top = ph.topDomains, !top.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Top Domains")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(D4rkTheme.foreground)
                            ForEach(top.prefix(10)) { item in
                                HStack {
                                    Text(item.domain)
                                        .font(.caption.monospaced())
                                        .foregroundStyle(D4rkTheme.foreground)
                                        .lineLimit(1)
                                    Spacer()
                                    Text("\(item.count)")
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(D4rkTheme.cyan)
                                }
                                .padding(.vertical, 2)
                            }
                        }
                        .d4rkCard()
                    }

                    if let queries = ph.queries, !queries.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Recent Queries")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(D4rkTheme.foreground)
                            ForEach(queries.prefix(20)) { q in
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(q.domain ?? "—")
                                            .font(.caption.monospaced())
                                            .foregroundStyle(D4rkTheme.foreground)
                                            .lineLimit(1)
                                        Text("\(q.client ?? "—") • \(q.time ?? "")")
                                            .font(.caption2)
                                            .foregroundStyle(D4rkTheme.muted)
                                    }
                                    Spacer()
                                    StatusPill(
                                        text: (q.blocked == true) ? "BLOCKED" : "OK",
                                        color: (q.blocked == true) ? D4rkTheme.danger : D4rkTheme.success
                                    )
                                }
                                .padding(.vertical, 2)
                            }
                        }
                        .d4rkCard()
                    }
                } else if isLoading {
                    ProgressView("Loading Pi-hole...")
                        .tint(D4rkTheme.accent)
                        .padding(.top, 80)
                } else {
                    emptyDNSCard(name: "Pi-hole")
                }
            }
            .padding(16)
        }
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        defer { isLoading = false }
        errorMessage = nil
        do {
            pihole = try await appState.api.piholeStats()
        } catch APIError.unauthorized {
            appState.unpair()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func setBlocking(_ enabled: Bool) async {
        toggling = true
        defer { toggling = false }
        do {
            try await appState.api.setPiholeBlocking(enabled: enabled)
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private func dnsTile(title: String, value: String, color: Color) -> some View {
    VStack(alignment: .leading, spacing: 4) {
        Text(value)
            .font(.headline.monospacedDigit())
            .foregroundStyle(color)
        Text(title)
            .font(.caption2)
            .foregroundStyle(D4rkTheme.muted)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(10)
    .background(D4rkTheme.surface2)
    .clipShape(RoundedRectangle(cornerRadius: 10))
}

private func emptyDNSCard(name: String) -> some View {
    VStack(spacing: 8) {
        Image(systemName: "network.slash")
            .font(.title)
            .foregroundStyle(D4rkTheme.muted)
        Text("\(name) not enabled")
            .font(.headline)
            .foregroundStyle(D4rkTheme.foreground)
        Text("Enable \(name) in your dashboard Settings to view DNS metrics and controls here.")
            .font(.caption)
            .foregroundStyle(D4rkTheme.muted)
            .multilineTextAlignment(.center)
    }
    .frame(maxWidth: .infinity)
    .d4rkCard(padding: 28)
}
