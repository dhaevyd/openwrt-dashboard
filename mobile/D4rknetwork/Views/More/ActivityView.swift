import SwiftUI

struct ActivityView: View {
    @EnvironmentObject private var appState: AppState

    enum Tab: String, CaseIterable, Identifiable {
        case insights = "Traffic Insights"
        case syslog = "Syslog"
        var id: String { rawValue }
    }

    enum SyslogFilter: String, CaseIterable, Identifiable {
        case all = "all", issues = "issues", reboots = "reboots"
        var id: String { rawValue }
        var label: String { rawValue.capitalized }
    }

    @State private var tab: Tab = .insights
    @State private var insights: InsightsResponse?
    @State private var syslog: SyslogResponse?
    @State private var syslogFilter: SyslogFilter = .all
    @State private var syslogSearch = ""
    @State private var isLoading = true

    var body: some View {
        ZStack {
            D4rkTheme.background.ignoresSafeArea()

            VStack(spacing: 0) {
                Picker("Mode", selection: $tab) {
                    ForEach(Tab.allCases) { t in Text(t.rawValue).tag(t) }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)

                if tab == .insights {
                    insightsView
                } else {
                    syslogView
                }
            }
        }
        .navigationTitle("Activity")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private var insightsView: some View {
        ScrollView {
            VStack(spacing: 14) {
                if let ins = insights, ins.available {
                    // Summary risk KPIs
                    HStack(spacing: 10) {
                        summaryTile("Total", "\(ins.summary.total)", D4rkTheme.cyan)
                        summaryTile("Blocked", "\(ins.summary.blocked)", D4rkTheme.danger)
                        summaryTile("Flagged", "\(ins.summary.suspicious + ins.summary.concerning)", D4rkTheme.warning)
                    }

                    if !ins.geoPoints.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Destination Countries")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(D4rkTheme.foreground)
                            ForEach(ins.geoPoints.sorted(by: { $0.count > $1.count }).prefix(8)) { geo in
                                HStack {
                                    Text("\(geo.country) (\(geo.countryCode))")
                                        .font(.caption)
                                        .foregroundStyle(D4rkTheme.foreground)
                                    Spacer()
                                    Text("\(geo.count)")
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(D4rkTheme.cyan)
                                }
                            }
                        }
                        .d4rkCard()
                    }

                    if !ins.topApps.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Top Applications")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(D4rkTheme.foreground)
                            ForEach(ins.topApps.prefix(8)) { app in
                                HStack {
                                    Text(app.label).font(.caption.weight(.medium)).foregroundStyle(D4rkTheme.foreground)
                                    Spacer()
                                    Text("\(app.count)").font(.caption.monospacedDigit()).foregroundStyle(D4rkTheme.accentSoft)
                                }
                            }
                        }
                        .d4rkCard()
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Recent Flows (\(ins.flows.count))")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(D4rkTheme.foreground)

                        ForEach(ins.flows.prefix(40)) { flow in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(flow.domain.isEmpty ? flow.destination : flow.domain)
                                        .font(.caption.monospaced().weight(.medium))
                                        .foregroundStyle(D4rkTheme.foreground)
                                        .lineLimit(1)
                                    Spacer()
                                    StatusPill(
                                        text: flow.action.uppercased(),
                                        color: flow.action == "block" ? D4rkTheme.danger : D4rkTheme.success
                                    )
                                }
                                HStack(spacing: 6) {
                                    Text(flow.client).font(.caption2).foregroundStyle(D4rkTheme.muted)
                                    if !flow.app.isEmpty {
                                        Text("• \(flow.app)").font(.caption2).foregroundStyle(D4rkTheme.accentSoft)
                                    }
                                    if let cc = flow.countryCode {
                                        Text("• \(cc)").font(.caption2.monospaced()).foregroundStyle(D4rkTheme.muted)
                                    }
                                    Spacer()
                                    if flow.risk != "low" {
                                        Text(flow.risk.uppercased())
                                            .font(.system(size: 9, weight: .bold))
                                            .foregroundStyle(flow.risk == "concerning" ? D4rkTheme.danger : D4rkTheme.warning)
                                    }
                                }
                            }
                            .padding(8)
                            .background(D4rkTheme.surface2)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                    }
                    .d4rkCard()
                } else if isLoading {
                    ProgressView("Analyzing traffic flows...").tint(D4rkTheme.accent).padding(.top, 60)
                } else {
                    Text("Traffic insights unavailable on this router.")
                        .font(.caption)
                        .foregroundStyle(D4rkTheme.muted)
                        .padding(.top, 60)
                }
            }
            .padding(16)
        }
        .refreshable { await load() }
    }

    private var syslogView: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                Picker("Filter", selection: $syslogFilter) {
                    ForEach(SyslogFilter.allCases) { f in Text(f.label).tag(f) }
                }
                .pickerStyle(.segmented)
                .onChange(of: syslogFilter) { _, _ in Task { await loadSyslog() } }

                Button(role: .destructive) {
                    Task {
                        try? await appState.api.clearSyslog()
                        await loadSyslog()
                    }
                } label: {
                    Image(systemName: "trash").font(.caption)
                }
                .buttonStyle(.bordered)
                .tint(D4rkTheme.danger)
            }
            .padding(.horizontal, 16)

            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(D4rkTheme.muted)
                TextField("Search syslog...", text: $syslogSearch)
                    .font(.caption.monospaced())
                    .onSubmit { Task { await loadSyslog() } }
            }
            .padding(8)
            .background(D4rkTheme.surface)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .padding(.horizontal, 16)

            List {
                ForEach(syslog?.entries ?? []) { entry in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            StatusPill(text: entry.severity.uppercased(), color: severityColor(entry.severity))
                            Spacer()
                            Text(entry.ts).font(.caption2.monospaced()).foregroundStyle(D4rkTheme.muted).lineLimit(1)
                        }
                        Text(entry.line)
                            .font(.caption2.monospaced())
                            .foregroundStyle(D4rkTheme.foreground)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .listRowBackground(D4rkTheme.surface)
                }
            }
            .scrollContentBackground(.hidden)
            .refreshable { await loadSyslog() }
        }
    }

    private func summaryTile(_ title: String, _ value: String, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(value).font(.title3.weight(.bold).monospacedDigit()).foregroundStyle(color)
            Text(title).font(.caption2).foregroundStyle(D4rkTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .d4rkCard(padding: 12)
    }

    private func severityColor(_ sev: String) -> Color {
        switch sev.lowercased() {
        case "critical", "error": return D4rkTheme.danger
        case "warn", "warning": return D4rkTheme.warning
        case "reboot": return D4rkTheme.accentSoft
        default: return D4rkTheme.muted
        }
    }

    private func load() async {
        defer { isLoading = false }
        async let ins = appState.api.insights()
        async let sys = appState.api.syslog(filter: syslogFilter.rawValue, query: syslogSearch)
        insights = try? await ins
        syslog = try? await sys
    }

    private func loadSyslog() async {
        syslog = try? await appState.api.syslog(filter: syslogFilter.rawValue, query: syslogSearch)
    }
}
