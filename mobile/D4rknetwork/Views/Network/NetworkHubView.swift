import Charts
import SwiftUI

struct NetworkHubView: View {
    @EnvironmentObject private var appState: AppState

    enum Section: String, CaseIterable, Identifiable {
        case interfaces = "Interfaces"
        case wifi = "Wi-Fi"
        case firewall = "Firewall"
        case topology = "Topology"
        var id: String { rawValue }
    }

    @State private var section: Section = .interfaces
    @State private var dump: NetworkDumpResponse?
    @State private var overview: OverviewResponse?
    @State private var forwards: [PortForwardRule] = []
    @State private var firewallRules: [FirewallRuleItem] = []
    @State private var rfScan: RFScanResponse?
    @State private var scanningRF = false
    @State private var showAddForward = false
    @State private var isLoading = true
    @State private var feedback: String?

    // Add Port Forward form state
    @State private var pfName = ""
    @State private var pfProto = "tcp"
    @State private var pfExtPort = ""
    @State private var pfDestIP = ""
    @State private var pfDestPort = ""

    var body: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()

                VStack(spacing: 0) {
                    Picker("Section", selection: $section) {
                        ForEach(Section.allCases) { s in
                            Text(s.rawValue).tag(s)
                        }
                    }
                    .pickerStyle(.segmented)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)

                    ScrollView {
                        VStack(spacing: 14) {
                            if let feedback {
                                HStack {
                                    Text(feedback)
                                        .font(.caption)
                                        .foregroundStyle(D4rkTheme.accentSoft)
                                    Spacer()
                                    Button { self.feedback = nil } label: {
                                        Image(systemName: "xmark").font(.caption2).foregroundStyle(D4rkTheme.muted)
                                    }
                                }
                                .d4rkCard(padding: 10)
                            }

                            switch section {
                            case .interfaces: interfacesView
                            case .wifi: wifiView
                            case .firewall: firewallView
                            case .topology: TopologyCanvasView(overview: overview)
                            }
                        }
                        .padding(16)
                    }
                    .refreshable { await load() }
                }
            }
            .navigationTitle("Network")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if section == .firewall {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { showAddForward = true } label: {
                            Image(systemName: "plus")
                        }
                    }
                }
            }
            .task { await load() }
            .sheet(isPresented: $showAddForward) { addPortForwardSheet }
        }
    }

    // MARK: - Interfaces & Routes

    @ViewBuilder
    private var interfacesView: some View {
        if let interfaces = dump?.interfaces, !interfaces.isEmpty {
            ForEach(interfaces.indices, id: \.self) { idx in
                let iface = interfaces[idx]
                let name = iface.interface ?? "iface"
                let up = iface.up == true
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(name.uppercased())
                                .font(.headline.monospaced())
                                .foregroundStyle(D4rkTheme.foreground)
                            Text([iface.proto, iface.l3Device ?? iface.device].compactMap { $0 }.joined(separator: " • "))
                                .font(.caption)
                                .foregroundStyle(D4rkTheme.muted)
                        }
                        Spacer()
                        StatusPill(text: up ? "UP" : "DOWN", color: up ? D4rkTheme.success : D4rkTheme.danger)
                    }

                    if let addr = iface.ipv4Address?.first?.address {
                        let mask = iface.ipv4Address?.first?.mask.map { "/\($0)" } ?? ""
                        HStack {
                            Text("IPv4").font(.caption).foregroundStyle(D4rkTheme.muted)
                            Spacer()
                            Text("\(addr)\(mask)").font(.caption.monospaced()).foregroundStyle(D4rkTheme.foreground)
                        }
                    }
                    if let uptime = iface.uptime {
                        HStack {
                            Text("Uptime").font(.caption).foregroundStyle(D4rkTheme.muted)
                            Spacer()
                            Text(ByteFormat.uptime(uptime)).font(.caption.monospaced()).foregroundStyle(D4rkTheme.foreground)
                        }
                    }

                    HStack(spacing: 8) {
                        actionButton(up ? "Bring Down" : "Bring Up", color: up ? D4rkTheme.warning : D4rkTheme.success) {
                            await runRouterAction(up ? "interface_down" : "interface_up", params: ["interface": name])
                        }
                        if iface.proto == "dhcp" {
                            actionButton("Renew DHCP", color: D4rkTheme.cyan) {
                                await runRouterAction("interface_renew", params: ["interface": name])
                            }
                        }
                    }
                }
                .d4rkCard()
            }

            if let routes = dump?.routes, !routes.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Routing Table (\(routes.count))")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(D4rkTheme.foreground)
                    ForEach(routes.prefix(15)) { rt in
                        HStack {
                            Text("\(rt.target ?? "0.0.0.0")/\(rt.mask ?? 0)")
                                .font(.caption.monospaced())
                                .foregroundStyle(D4rkTheme.foreground)
                            Spacer()
                            Text(rt.nexthop ?? rt.interface ?? "direct")
                                .font(.caption2.monospaced())
                                .foregroundStyle(D4rkTheme.muted)
                        }
                        .padding(.vertical, 2)
                    }
                }
                .d4rkCard()
            }
        } else if isLoading {
            ProgressView("Loading interfaces...").tint(D4rkTheme.accent).padding(.top, 60)
        }
    }

    // MARK: - Wi-Fi & RF Spectrum

    @ViewBuilder
    private var wifiView: some View {
        if let radios = overview?.wifi, !radios.isEmpty {
            ForEach(radios) { radio in
                let dev = radio.dev ?? ""
                let clientsOnRadio = (overview?.wifiClients ?? []).filter { $0.dev == dev }
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(radio.ssid ?? dev)
                                .font(.headline)
                                .foregroundStyle(D4rkTheme.foreground)
                            Text("\(radio.band ?? "Wi-Fi") • Channel \(radio.channel.map(String.init) ?? "Auto") • \(radio.txpower.map { "\($0) dBm" } ?? "—")")
                                .font(.caption)
                                .foregroundStyle(D4rkTheme.muted)
                        }
                        Spacer()
                        StatusPill(text: "\(clientsOnRadio.count) CLIENTS", color: D4rkTheme.cyan)
                    }

                    if !dev.isEmpty {
                        HStack(spacing: 8) {
                            actionButton("Reload Radio", color: D4rkTheme.accentSoft) {
                                await runRouterAction("wifi_reconf", params: ["device": dev])
                            }
                            actionButton("Up", color: D4rkTheme.success) {
                                await runRouterAction("wifi_up", params: ["device": dev])
                            }
                            actionButton("Down", color: D4rkTheme.danger) {
                                await runRouterAction("wifi_down", params: ["device": dev])
                            }
                        }
                    }
                }
                .d4rkCard()
            }
        }

        // RF Spectrum Scan Card
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("RF Spectrum Scan", systemImage: "waveform.path.ecg")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(D4rkTheme.foreground)
                Spacer()
                Button {
                    Task { await performRFScan() }
                } label: {
                    if scanningRF {
                        ProgressView().controlSize(.small)
                    } else {
                        Text("Scan Airwaves").font(.caption.weight(.semibold))
                    }
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
                .disabled(scanningRF)
            }

            if let rfScan, !rfScan.channels.isEmpty {
                Chart(rfScan.channels) { ch in
                    BarMark(
                        x: .value("Ch", "Ch \(ch.channel)"),
                        y: .value("APs", ch.count)
                    )
                    .foregroundStyle(ch.band.contains("5") ? D4rkTheme.cyan : D4rkTheme.accent)
                }
                .frame(height: 110)

                ForEach(rfScan.networks.prefix(12)) { net in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(net.ssid.isEmpty ? "(Hidden SSID)" : net.ssid)
                                .font(.caption.weight(.medium))
                                .foregroundStyle(D4rkTheme.foreground)
                            Text("\(net.band) • Ch \(net.channel) • \(net.encryption)")
                                .font(.caption2)
                                .foregroundStyle(D4rkTheme.muted)
                        }
                        Spacer()
                        Text("\(net.signal) dBm")
                            .font(.caption.monospaced())
                            .foregroundStyle(net.signal > -65 ? D4rkTheme.warning : D4rkTheme.muted)
                    }
                    .padding(.vertical, 2)
                }
            } else {
                Text("Scan nearby 2.4 GHz & 5 GHz channels to spot interference and pick cleaner channels.")
                    .font(.caption)
                    .foregroundStyle(D4rkTheme.muted)
            }
        }
        .d4rkCard()
    }

    // MARK: - Firewall & Port Forwards

    @ViewBuilder
    private var firewallView: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Port Forwards (\(forwards.count))")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(D4rkTheme.foreground)
                Spacer()
                Button("Add Rule") { showAddForward = true }
                    .font(.caption.weight(.semibold))
            }

            if forwards.isEmpty {
                Text("No port forwarding rules found.")
                    .font(.caption)
                    .foregroundStyle(D4rkTheme.muted)
            } else {
                ForEach(forwards) { pf in
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(pf.name)
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(D4rkTheme.foreground)
                            Text("WAN:\(pf.srcDport) → \(pf.destIP):\(pf.destPort) (\(pf.proto))")
                                .font(.caption2.monospaced())
                                .foregroundStyle(D4rkTheme.muted)
                        }
                        Spacer()
                        Toggle("", isOn: Binding(
                            get: { pf.enabled },
                            set: { next in
                                Task {
                                    await runRouterAction("port_forward_toggle", params: ["configId": pf.id, "enabled": next])
                                }
                            }
                        ))
                        .labelsHidden()

                        Button(role: .destructive) {
                            Task { await runRouterAction("port_forward_delete", params: ["configId": pf.id]) }
                        } label: {
                            Image(systemName: "trash").font(.caption).foregroundStyle(D4rkTheme.danger)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        }
        .d4rkCard()

        VStack(alignment: .leading, spacing: 8) {
            Text("Firewall Rules (\(firewallRules.count))")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(D4rkTheme.foreground)

            ForEach(firewallRules.prefix(20)) { rule in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(rule.name)
                            .font(.caption.weight(.medium))
                            .foregroundStyle(rule.enabled ? D4rkTheme.foreground : D4rkTheme.muted)
                        Text("\(rule.src) → \(rule.dest) • \(rule.proto)")
                            .font(.caption2.monospaced())
                            .foregroundStyle(D4rkTheme.muted)
                    }
                    Spacer()
                    StatusPill(
                        text: rule.target.uppercased(),
                        color: rule.target.uppercased() == "ACCEPT" ? D4rkTheme.success : D4rkTheme.danger
                    )
                }
                .padding(.vertical, 3)
            }
        }
        .d4rkCard()
    }

    private var addPortForwardSheet: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()
                Form {
                    SwiftUI.Section("Rule Details") {
                        TextField("Name (e.g. WireGuard)", text: $pfName)
                        Picker("Protocol", selection: $pfProto) {
                            Text("TCP").tag("tcp")
                            Text("UDP").tag("udp")
                            Text("TCP + UDP").tag("tcp udp")
                        }
                        TextField("External Port (e.g. 443)", text: $pfExtPort).keyboardType(.numberPad)
                        TextField("Destination LAN IP", text: $pfDestIP).keyboardType(.numbersAndPunctuation)
                        TextField("Destination Port", text: $pfDestPort).keyboardType(.numberPad)
                    }
                    SwiftUI.Section {
                        Button("Create Port Forward") {
                            showAddForward = false
                            Task {
                                await runRouterAction("port_forward_add", params: [
                                    "name": pfName,
                                    "proto": pfProto,
                                    "src_dport": pfExtPort,
                                    "dest_ip": pfDestIP,
                                    "dest_port": pfDestPort.isEmpty ? pfExtPort : pfDestPort,
                                ])
                                pfName = ""; pfExtPort = ""; pfDestIP = ""; pfDestPort = ""
                            }
                        }
                        .disabled(pfName.isEmpty || pfExtPort.isEmpty || pfDestIP.isEmpty)
                    }
                }
                .scrollContentBackground(.hidden)
            }
            .navigationTitle("Add Port Forward")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { showAddForward = false } }
            }
        }
        .presentationDetents([.medium])
    }

    private func actionButton(_ title: String, color: Color, action: @escaping () async -> Void) -> some View {
        Button {
            Task { await action() }
        } label: {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(color)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(color.opacity(0.14))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(color.opacity(0.3), lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 8))
        }
    }

    private func load() async {
        defer { isLoading = false }
        async let netReq = appState.api.networkDump()
        async let ovReq = appState.api.overview()
        async let fwReq = appState.api.firewallConfig()
        dump = try? await netReq
        overview = try? await ovReq
        if let fw = try? await fwReq {
            forwards = fw.forwards
            firewallRules = fw.rules
        }
    }

    private func runRouterAction(_ action: String, params: [String: Any]) async {
        do {
            try await appState.api.routerAction(action: action, params: params)
            feedback = "Applied \(action.replacingOccurrences(of: "_", with: " "))."
            await load()
        } catch {
            feedback = error.localizedDescription
        }
    }

    private func performRFScan() async {
        scanningRF = true
        defer { scanningRF = false }
        do {
            rfScan = try await appState.api.runRFScan()
        } catch {
            feedback = error.localizedDescription
        }
    }
}
