import SwiftUI

struct MoreHubView: View {
    @EnvironmentObject private var appState: AppState

    @State private var alerts: [NotificationItem] = []
    @State private var showRebootPrompt = false
    @State private var rebootPassword = ""
    @State private var rebootMessage: String?
    @State private var confirmUnpair = false

    var body: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()

                List {
                    // SYSTEM & TELEMETRY
                    Section("System & Telemetry") {
                        NavigationLink {
                            ActivityView()
                        } label: {
                            hubRow("Activity & Insights", subtitle: "Traffic flows, countries & syslog", icon: "waveform.path.ecg", color: D4rkTheme.cyan)
                        }
                        .listRowBackground(D4rkTheme.surface)

                        NavigationLink {
                            DiagnosticsView()
                        } label: {
                            hubRow("Diagnostics & Speedtest", subtitle: "Speedtest, ping, traceroute & DNS", icon: "terminal.fill", color: D4rkTheme.accentSoft)
                        }
                        .listRowBackground(D4rkTheme.surface)

                        NavigationLink {
                            AlertsFeedView(items: $alerts)
                        } label: {
                            HStack {
                                hubRow("Alerts Inbox", subtitle: "Warnings, errors & reboots", icon: "bell.badge.fill", color: D4rkTheme.warning)
                                Spacer()
                                if appState.unreadAlerts > 0 {
                                    StatusPill(text: "\(appState.unreadAlerts)", color: D4rkTheme.danger)
                                }
                            }
                        }
                        .listRowBackground(D4rkTheme.surface)
                    }

                    // INFRASTRUCTURE
                    Section("Infrastructure") {
                        NavigationLink {
                            StorageView()
                        } label: {
                            hubRow("Storage", subtitle: "Mounts, drives & USB devices", icon: "internaldrive.fill", color: D4rkTheme.success)
                        }
                        .listRowBackground(D4rkTheme.surface)

                        NavigationLink {
                            ContainersView()
                        } label: {
                            hubRow("Containers (LXC)", subtitle: "Status, resources & live logs", icon: "shippingbox.fill", color: D4rkTheme.cyan)
                        }
                        .listRowBackground(D4rkTheme.surface)

                        NavigationLink {
                            FilesBrowserView()
                        } label: {
                            hubRow("Router Files", subtitle: "Browse drives & unlock protected paths", icon: "folder.fill", color: D4rkTheme.accentSoft)
                        }
                        .listRowBackground(D4rkTheme.surface)

                        NavigationLink {
                            SystemSettingsView()
                        } label: {
                            hubRow("System Settings", subtitle: "Services, dashboard name & paired devices", icon: "gearshape.fill", color: D4rkTheme.cyan)
                        }
                        .listRowBackground(D4rkTheme.surface)
                    }

                    // SECURITY & APP LOCK
                    Section("App Security") {
                        Toggle(isOn: $appState.biometricLockEnabled) {
                            Label("Face ID / Passcode Lock", systemImage: "faceid")
                                .foregroundStyle(D4rkTheme.foreground)
                        }
                        .listRowBackground(D4rkTheme.surface)
                    }

                    // PAIRED SERVER & ROUTER ACTIONS
                    Section("Paired Dashboard") {
                        if let creds = appState.credentials {
                            infoRow("Server", creds.serverURL)
                            infoRow("Account", creds.username)
                            infoRow("Device ID", creds.deviceId)
                            if let ver = appState.bootstrap?.version {
                                infoRow("Server Version", "v\(ver)")
                            }
                            if let plat = appState.bootstrap?.platform {
                                infoRow("Platform", plat.uppercased())
                            }
                        }

                        if let rebootMessage {
                            Text(rebootMessage)
                                .font(.caption)
                                .foregroundStyle(D4rkTheme.accentSoft)
                                .listRowBackground(D4rkTheme.surface)
                        }

                        Button {
                            showRebootPrompt = true
                        } label: {
                            Label("Reboot Router", systemImage: "power")
                                .foregroundStyle(D4rkTheme.warning)
                        }
                        .listRowBackground(D4rkTheme.surface)

                        Button(role: .destructive) {
                            confirmUnpair = true
                        } label: {
                            Label("Unpair This iPhone", systemImage: "iphone.slash")
                                .foregroundStyle(D4rkTheme.danger)
                        }
                        .listRowBackground(D4rkTheme.surface)
                    }
                }
                .scrollContentBackground(.hidden)
                .refreshable { await loadAlerts() }
            }
            .navigationTitle("More")
            .navigationBarTitleDisplayMode(.inline)
            .task { await loadAlerts() }
            .alert("Reboot Router?", isPresented: $showRebootPrompt) {
                SecureField("Dashboard password", text: $rebootPassword)
                Button("Reboot", role: .destructive) {
                    Task { await triggerReboot() }
                }
                Button("Cancel", role: .cancel) { rebootPassword = "" }
            } message: {
                Text("Enter your dashboard password to reboot the router.")
            }
            .confirmationDialog(
                "Unpair this iPhone?",
                isPresented: $confirmUnpair,
                titleVisibility: .visible
            ) {
                Button("Unpair", role: .destructive) { appState.unpair() }
            } message: {
                Text("Clears Keychain tokens on this iPhone. Scan a fresh D4rkOrbit glyph in Settings → Mobile App to reconnect.")
            }
        }
    }

    private func hubRow(_ title: String, subtitle: String, icon: String, color: Color) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.subheadline)
                .foregroundStyle(color)
                .frame(width: 30, height: 30)
                .background(color.opacity(0.14))
                .clipShape(RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(D4rkTheme.foreground)
                Text(subtitle)
                    .font(.caption2)
                    .foregroundStyle(D4rkTheme.muted)
            }
        }
    }

    private func infoRow(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label).font(.caption).foregroundStyle(D4rkTheme.muted)
            Spacer()
            Text(value).font(.caption.monospaced()).foregroundStyle(D4rkTheme.foreground).lineLimit(1)
        }
        .listRowBackground(D4rkTheme.surface)
    }

    private func loadAlerts() async {
        if let res = try? await appState.api.notifications() {
            alerts = res.items
            appState.unreadAlerts = res.unreadCount
        }
    }

    private func triggerReboot() async {
        let pw = rebootPassword
        rebootPassword = ""
        do {
            try await appState.api.routerAction(action: "reboot", dashboardPassword: pw)
            rebootMessage = "Router reboot command accepted."
        } catch {
            rebootMessage = error.localizedDescription
        }
    }
}

struct AlertsFeedView: View {
    @EnvironmentObject private var appState: AppState
    @Binding var items: [NotificationItem]

    var body: some View {
        ZStack {
            D4rkTheme.background.ignoresSafeArea()

            if items.isEmpty {
                VStack(spacing: 8) {
                    Image(systemName: "checkmark.shield.fill")
                        .font(.largeTitle)
                        .foregroundStyle(D4rkTheme.success)
                    Text("All Clear")
                        .font(.headline)
                        .foregroundStyle(D4rkTheme.foreground)
                    Text("No recent warnings, errors, or reboot events.")
                        .font(.caption)
                        .foregroundStyle(D4rkTheme.muted)
                }
            } else {
                List {
                    ForEach(items) { item in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                StatusPill(text: item.severity.uppercased(), color: severityColor(item.severity))
                                Spacer()
                                Text(item.ts).font(.caption2.monospaced()).foregroundStyle(D4rkTheme.muted).lineLimit(1)
                            }
                            Text(item.line)
                                .font(.caption.monospaced())
                                .foregroundStyle(D4rkTheme.foreground)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .listRowBackground(D4rkTheme.surface)
                    }
                }
                .scrollContentBackground(.hidden)
                .refreshable { await reload() }
            }
        }
        .navigationTitle("Alerts")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if appState.unreadAlerts > 0 {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Mark Read") {
                        Task {
                            try? await appState.api.markNotificationsRead()
                            appState.unreadAlerts = 0
                            await reload()
                        }
                    }
                }
            }
        }
    }

    private func severityColor(_ sev: String) -> Color {
        switch sev.lowercased() {
        case "critical", "error": return D4rkTheme.danger
        case "reboot": return D4rkTheme.accentSoft
        default: return D4rkTheme.warning
        }
    }

    private func reload() async {
        if let res = try? await appState.api.notifications() {
            items = res.items
            appState.unreadAlerts = res.unreadCount
        }
    }
}
