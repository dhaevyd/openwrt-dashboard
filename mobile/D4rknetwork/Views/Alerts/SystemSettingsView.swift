import SwiftUI

struct SystemSettingsView: View {
    @EnvironmentObject private var appState: AppState

    @State private var dashboardName = ""
    @State private var devices: [PairedDeviceInfo] = []
    @State private var serviceName = "dnsmasq"
    @State private var feedback: String?
    @State private var busy = false

    private let commonServices = [
        "dnsmasq", "firewall", "network", "uhttpd",
        "dropbear", "adguardhome", "vpn-manager", "pbr",
    ]

    var body: some View {
        ZStack {
            D4rkTheme.background.ignoresSafeArea()

            List {
                if let feedback {
                    Text(feedback)
                        .font(.caption)
                        .foregroundStyle(D4rkTheme.accentSoft)
                        .listRowBackground(D4rkTheme.surface)
                }

                // Dashboard Name
                SwiftUI.Section("Dashboard") {
                    HStack(spacing: 8) {
                        TextField("Dashboard name", text: $dashboardName)
                            .foregroundStyle(D4rkTheme.foreground)
                        Button("Save") {
                            Task { await saveName() }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(busy || dashboardName.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                    .listRowBackground(D4rkTheme.surface)
                }

                // Router Service Controls
                SwiftUI.Section("Router Services") {
                    Picker("Service", selection: $serviceName) {
                        ForEach(commonServices, id: \.self) { svc in
                            Text(svc).tag(svc)
                        }
                    }
                    .listRowBackground(D4rkTheme.surface)

                    HStack(spacing: 8) {
                        serviceBtn("Start", action: "start", color: D4rkTheme.success)
                        serviceBtn("Restart", action: "restart", color: D4rkTheme.cyan)
                        serviceBtn("Stop", action: "stop", color: D4rkTheme.warning)
                        serviceBtn("Reload", action: "reload", color: D4rkTheme.accentSoft)
                    }
                    .disabled(busy)
                    .listRowBackground(D4rkTheme.surface)
                }

                // Paired Mobile Devices
                SwiftUI.Section("Paired Mobile Devices (\(devices.count))") {
                    if devices.isEmpty {
                        Text("No paired devices returned.")
                            .font(.caption)
                            .foregroundStyle(D4rkTheme.muted)
                            .listRowBackground(D4rkTheme.surface)
                    } else {
                        ForEach(devices) { dev in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(dev.name)
                                        .font(.subheadline.weight(.medium))
                                        .foregroundStyle(D4rkTheme.foreground)
                                    Text("\(dev.model) • \(dev.osVersion)")
                                        .font(.caption2)
                                        .foregroundStyle(D4rkTheme.muted)
                                }
                                Spacer()
                                if dev.id == appState.credentials?.deviceId {
                                    StatusPill(text: "This iPhone", color: D4rkTheme.accentSoft)
                                } else {
                                    Button("Revoke", role: .destructive) {
                                        Task { await revoke(dev.id) }
                                    }
                                    .font(.caption.weight(.semibold))
                                    .buttonStyle(.bordered)
                                    .controlSize(.small)
                                }
                            }
                            .listRowBackground(D4rkTheme.surface)
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .refreshable { await load() }
        }
        .navigationTitle("System Settings")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private func serviceBtn(_ title: String, action: String, color: Color) -> some View {
        Button {
            Task { await runService(action) }
        } label: {
            Text(title)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(color)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 6)
                .background(color.opacity(0.14))
                .clipShape(RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(.plain)
    }

    private func load() async {
        dashboardName = appState.bootstrap?.serverName ?? appState.credentials?.serverName ?? ""
        if let list = try? await appState.api.mobileDevices() {
            devices = list
        }
    }

    private func saveName() async {
        busy = true
        defer { busy = false }
        let trimmed = dashboardName.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try await appState.api.updateDashboardName(trimmed)
            feedback = "Dashboard renamed to \(trimmed)."
            await appState.refreshBootstrap()
        } catch {
            feedback = error.localizedDescription
        }
    }

    private func runService(_ action: String) async {
        busy = true
        defer { busy = false }
        do {
            try await appState.api.routerAction(action: "service_action", params: [
                "name": serviceName,
                "action": action,
            ])
            feedback = "\(serviceName): \(action) completed."
        } catch {
            feedback = error.localizedDescription
        }
    }

    private func revoke(_ id: String) async {
        busy = true
        defer { busy = false }
        do {
            try await appState.api.revokeMobileDevice(id: id)
            feedback = "Device revoked."
            await load()
        } catch {
            feedback = error.localizedDescription
        }
    }
}
