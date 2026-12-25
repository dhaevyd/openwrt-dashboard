import SwiftUI
import UIKit

struct ClientsView: View {
    @EnvironmentObject private var appState: AppState

    enum FilterMode: String, CaseIterable, Identifiable {
        case all = "All", wifi = "Wi-Fi", wired = "Wired"
        var id: String { rawValue }
    }

    @State private var clients: [EnrichedClient] = []
    @State private var filter: FilterMode = .all
    @State private var search = ""
    @State private var selectedClient: EnrichedClient?
    @State private var isLoading = true
    @State private var errorMessage: String?

    private var filtered: [EnrichedClient] {
        clients.filter { c in
            switch filter {
            case .all: break
            case .wifi: if !c.wifi { return false }
            case .wired: if c.wifi { return false }
            }
            let q = search.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            guard !q.isEmpty else { return true }
            return c.hostname.lowercased().contains(q)
                || c.ip.lowercased().contains(q)
                || c.mac.lowercased().contains(q)
                || (c.band?.lowercased().contains(q) ?? false)
        }
    }

    var body: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()

                if isLoading && clients.isEmpty {
                    ProgressView("Loading clients...")
                        .tint(D4rkTheme.accent)
                } else {
                    VStack(spacing: 0) {
                        Picker("Filter", selection: $filter) {
                            ForEach(FilterMode.allCases) { m in
                                Text(m.rawValue).tag(m)
                            }
                        }
                        .pickerStyle(.segmented)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 8)

                        List {
                            if let errorMessage {
                                Text(errorMessage)
                                    .font(.caption)
                                    .foregroundStyle(D4rkTheme.warning)
                                    .listRowBackground(D4rkTheme.surface)
                            }

                            if filtered.isEmpty && !isLoading {
                                VStack(spacing: 6) {
                                    Image(systemName: "desktopcomputer")
                                        .font(.title3)
                                        .foregroundStyle(D4rkTheme.muted)
                                    Text(clients.isEmpty ? "No clients reported by router" : "No matching clients")
                                        .font(.subheadline)
                                        .foregroundStyle(D4rkTheme.muted)
                                }
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 28)
                                .listRowBackground(Color.clear)
                            }

                            ForEach(filtered) { client in
                                Button {
                                    selectedClient = client
                                } label: {
                                    clientRow(client)
                                }
                                .listRowBackground(D4rkTheme.surface)
                            }
                        }
                        .scrollContentBackground(.hidden)
                        .refreshable { await load() }
                    }
                }
            }
            .navigationTitle("Clients (\(filtered.count))")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $search, prompt: "Filter hostname, IP, MAC, or band")
            .task { await load() }
            .sheet(item: $selectedClient) { client in
                ClientDetailSheet(client: client) {
                    Task { await load() }
                }
            }
        }
    }

    private func clientRow(_ client: EnrichedClient) -> some View {
        HStack(spacing: 12) {
            Image(systemName: client.wifi ? "wifi" : "cable.connector")
                .font(.subheadline)
                .foregroundStyle(client.wifi ? signalColor(client.signal) : D4rkTheme.accentSoft)
                .frame(width: 30, height: 30)
                .background(D4rkTheme.surface2)
                .clipShape(RoundedRectangle(cornerRadius: 8))

            VStack(alignment: .leading, spacing: 2) {
                Text(client.hostname.isEmpty ? "Unknown Device" : client.hostname)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(D4rkTheme.foreground)
                Text("\(client.ip)  •  \(client.mac.uppercased())")
                    .font(.caption2.monospaced())
                    .foregroundStyle(D4rkTheme.muted)
                    .lineLimit(1)
            }

            Spacer()

            VStack(alignment: .trailing, spacing: 3) {
                StatusPill(
                    text: client.band ?? (client.wifi ? "Wi-Fi" : "LAN"),
                    color: client.wifi ? D4rkTheme.cyan : D4rkTheme.muted
                )
                if let sig = client.signal {
                    Text("\(sig) dBm")
                        .font(.system(size: 10, design: .monospaced))
                        .foregroundStyle(signalColor(sig))
                }
            }
        }
    }

    private func signalColor(_ dbm: Int?) -> Color {
        guard let dbm else { return D4rkTheme.cyan }
        if dbm >= -60 { return D4rkTheme.success }
        if dbm >= -75 { return D4rkTheme.warning }
        return D4rkTheme.danger
    }

    private func load() async {
        defer { isLoading = false }
        errorMessage = nil
        do {
            async let clReq = appState.api.clients()
            async let ovReq = appState.api.overview()
            let (clRes, ovRes) = try await (try? clReq, try? ovReq)

            if clRes == nil && ovRes == nil {
                throw APIError.serverError(0, "Unable to load clients from router.")
            }

            var wifiByMac: [String: OverviewResponse.WifiClientAssoc] = [:]
            for wc in ovRes?.wifiClients ?? [] {
                wifiByMac[wc.mac.lowercased()] = wc
            }
            let overrides = ovRes?.clientOverrides ?? [:]

            var merged: [String: EnrichedClient] = [:]
            for c in clRes?.clients ?? [] {
                let key = c.mac.lowercased()
                let wc = wifiByMac[key]
                let ovName = overrides[key]?.hostname
                let entry = EnrichedClient(
                    mac: c.mac,
                    ip: c.ip,
                    hostname: ovName ?? c.hostname,
                    wifi: c.wifi || wc != nil,
                    band: wc?.band,
                    radioDev: wc?.dev,
                    signal: wc?.signal,
                    rxRateKbps: wc?.rxRate,
                    txRateKbps: wc?.txRate,
                    expires: c.expires
                )
                merged[key.isEmpty ? c.ip : key] = entry
            }

            // Fall back to / enrich with host hints from /api/overview (covers static/non-DHCP clients)
            for (mac, hint) in ovRes?.hints ?? [:] {
                let key = mac.lowercased()
                if merged[key] == nil {
                    let wc = wifiByMac[key]
                    let ovName = overrides[key]?.hostname
                    let ip = hint.ipaddrs?.first ?? ""
                    merged[key] = EnrichedClient(
                        mac: key,
                        ip: ip,
                        hostname: ovName ?? hint.name ?? (ip.isEmpty ? key.uppercased() : ip),
                        wifi: wc != nil,
                        band: wc?.band,
                        radioDev: wc?.dev,
                        signal: wc?.signal,
                        rxRateKbps: wc?.rxRate,
                        txRateKbps: wc?.txRate,
                        expires: nil
                    )
                }
            }

            clients = merged.values.sorted {
                $0.hostname.localizedCaseInsensitiveCompare($1.hostname) == .orderedAscending
            }
        } catch APIError.unauthorized {
            appState.unpair()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private struct ClientDetailSheet: View {
    @EnvironmentObject private var appState: AppState
    @Environment(\.dismiss) private var dismiss

    let client: EnrichedClient
    let onActionComplete: () -> Void

    @State private var busy = false
    @State private var feedback: String?

    var body: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()
                ScrollView {
                    VStack(spacing: 14) {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack {
                                Text(client.hostname.isEmpty ? "Unknown Device" : client.hostname)
                                    .font(.headline)
                                    .foregroundStyle(D4rkTheme.foreground)
                                Spacer()
                                StatusPill(
                                    text: client.band ?? (client.wifi ? "Wi-Fi" : "Wired LAN"),
                                    color: client.wifi ? D4rkTheme.cyan : D4rkTheme.accentSoft
                                )
                            }
                            Divider().overlay(D4rkTheme.border)
                            copyRow("IP Address", client.ip)
                            copyRow("MAC Address", client.mac.uppercased())
                            if let sig = client.signal {
                                detailRow("Wi-Fi Signal", "\(sig) dBm")
                            }
                            if let rx = client.rxRateKbps, let tx = client.txRateKbps {
                                detailRow("Link Rate", "↓ \(rx / 1000) Mbps  ↑ \(tx / 1000) Mbps")
                            }
                            if let dev = client.radioDev {
                                detailRow("Radio Interface", dev)
                            }
                        }
                        .d4rkCard()

                        if let feedback {
                            Text(feedback)
                                .font(.caption)
                                .foregroundStyle(D4rkTheme.accentSoft)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .d4rkCard(padding: 12)
                        }

                        VStack(spacing: 10) {
                            if !client.mac.isEmpty {
                                Button {
                                    Task { await sendWOL() }
                                } label: {
                                    Label("Wake-on-LAN", systemImage: "bolt.horizontal.fill")
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 10)
                                }
                                .buttonStyle(.bordered)
                                .tint(D4rkTheme.cyan)
                                .disabled(busy)

                                if !client.ip.isEmpty {
                                    Button {
                                        Task { await saveStaticLease() }
                                    } label: {
                                        Label("Reserve Static DHCP Lease", systemImage: "pin.fill")
                                            .frame(maxWidth: .infinity)
                                            .padding(.vertical, 10)
                                    }
                                    .buttonStyle(.bordered)
                                    .tint(D4rkTheme.accentSoft)
                                    .disabled(busy)
                                }
                            }

                            if client.wifi, let dev = client.radioDev {
                                Button {
                                    Task { await performWifiAction("wifi_kick", dev: dev) }
                                } label: {
                                    Label("Disconnect (Kick) Client", systemImage: "wifi.slash")
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 10)
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(D4rkTheme.warning)
                                .disabled(busy)

                                Button(role: .destructive) {
                                    Task { await performWifiAction("wifi_ban", dev: dev) }
                                } label: {
                                    Label("Kick & 60s Temp Ban", systemImage: "hand.raised.fill")
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 10)
                                }
                                .buttonStyle(.bordered)
                                .tint(D4rkTheme.danger)
                                .disabled(busy)
                            }
                        }
                    }
                    .padding(16)
                }
            }
            .navigationTitle("Client Details")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func copyRow(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label).font(.caption).foregroundStyle(D4rkTheme.muted)
            Spacer()
            Button {
                UIPasteboard.general.string = value
                feedback = "Copied \(value)"
            } label: {
                HStack(spacing: 4) {
                    Text(value).font(.caption.monospaced()).foregroundStyle(D4rkTheme.foreground)
                    Image(systemName: "doc.on.doc").font(.caption2).foregroundStyle(D4rkTheme.muted)
                }
            }
        }
    }

    private func detailRow(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label).font(.caption).foregroundStyle(D4rkTheme.muted)
            Spacer()
            Text(value).font(.caption.monospaced()).foregroundStyle(D4rkTheme.foreground)
        }
    }

    private func performWifiAction(_ action: String, dev: String) async {
        busy = true
        defer { busy = false }
        do {
            try await appState.api.routerAction(action: action, params: ["mac": client.mac, "device": dev])
            feedback = action == "wifi_ban" ? "Client kicked & banned for 60s." : "Client disconnected."
            onActionComplete()
        } catch {
            feedback = error.localizedDescription
        }
    }

    private func sendWOL() async {
        busy = true
        defer { busy = false }
        do {
            try await appState.api.routerAction(action: "wol_send", params: ["mac": client.mac])
            feedback = "Magic packet sent to \(client.mac.uppercased())."
        } catch {
            feedback = error.localizedDescription
        }
    }

    private func saveStaticLease() async {
        busy = true
        defer { busy = false }
        do {
            try await appState.api.routerAction(action: "client_save", params: [
                "name": client.hostname.isEmpty ? "client" : client.hostname,
                "ip": client.ip,
                "mac": client.mac,
            ])
            feedback = "Static lease reserved for \(client.ip)."
            onActionComplete()
        } catch {
            feedback = error.localizedDescription
        }
    }
}
