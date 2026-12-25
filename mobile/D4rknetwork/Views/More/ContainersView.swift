import SwiftUI

struct ContainersView: View {
    @EnvironmentObject private var appState: AppState

    @State private var containers: [ContainerItem] = []
    @State private var selected: ContainerItem?
    @State private var isLoading = true
    @State private var errorMessage: String?

    var body: some View {
        ZStack {
            D4rkTheme.background.ignoresSafeArea()

            if isLoading && containers.isEmpty {
                ProgressView("Loading containers...").tint(D4rkTheme.accent)
            } else if containers.isEmpty {
                VStack(spacing: 8) {
                    Image(systemName: "shippingbox").font(.largeTitle).foregroundStyle(D4rkTheme.muted)
                    Text("No LXC Containers")
                        .font(.headline)
                        .foregroundStyle(D4rkTheme.foreground)
                    Text(errorMessage ?? "No containers were reported by the router.")
                        .font(.caption)
                        .foregroundStyle(D4rkTheme.muted)
                        .multilineTextAlignment(.center)
                }
                .padding(24)
            } else {
                List {
                    ForEach(containers) { item in
                        Button {
                            selected = item
                        } label: {
                            HStack {
                                Image(systemName: "shippingbox.fill")
                                    .foregroundStyle(stateColor(item.state))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.name)
                                        .font(.subheadline.monospaced().weight(.semibold))
                                        .foregroundStyle(D4rkTheme.foreground)
                                    Text("Tap to view stats & logs")
                                        .font(.caption2)
                                        .foregroundStyle(D4rkTheme.muted)
                                }
                                Spacer()
                                StatusPill(text: item.state.uppercased(), color: stateColor(item.state))
                            }
                        }
                        .listRowBackground(D4rkTheme.surface)
                    }
                }
                .scrollContentBackground(.hidden)
                .refreshable { await load() }
            }
        }
        .navigationTitle("Containers")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .sheet(item: $selected) { item in
            ContainerDetailSheet(container: item)
        }
    }

    private func stateColor(_ state: String) -> Color {
        switch state.lowercased() {
        case "running": return D4rkTheme.success
        case "frozen": return D4rkTheme.warning
        default: return D4rkTheme.muted
        }
    }

    private func load() async {
        defer { isLoading = false }
        errorMessage = nil
        do {
            containers = try await appState.api.containerList()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private struct ContainerDetailSheet: View {
    @EnvironmentObject private var appState: AppState
    @Environment(\.dismiss) private var dismiss

    let container: ContainerItem
    @State private var detail: ContainerLogsResponse?
    @State private var isLoading = true
    @State private var busy = false
    @State private var feedback: String?

    var body: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()
                ScrollView {
                    VStack(spacing: 14) {
                        if let feedback {
                            Text(feedback)
                                .font(.caption)
                                .foregroundStyle(D4rkTheme.accentSoft)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .d4rkCard(padding: 12)
                        }

                        // Lifecycle controls matching web dashboard
                        HStack(spacing: 8) {
                            lifecycleButton("Start", icon: "play.fill", color: D4rkTheme.success) {
                                await runAction("container_start")
                            }
                            lifecycleButton("Restart", icon: "arrow.clockwise", color: D4rkTheme.cyan) {
                                await runAction("container_restart")
                            }
                            lifecycleButton("Stop", icon: "stop.fill", color: D4rkTheme.warning) {
                                await runAction("container_stop")
                            }
                            if container.state.lowercased() == "frozen" {
                                lifecycleButton("Thaw", icon: "sun.max.fill", color: D4rkTheme.accentSoft) {
                                    await runAction("container_unfreeze")
                                }
                            } else {
                                lifecycleButton("Freeze", icon: "snowflake", color: D4rkTheme.accentSoft) {
                                    await runAction("container_freeze")
                                }
                            }
                        }
                        .disabled(busy)

                        if let info = detail?.info {
                            VStack(alignment: .leading, spacing: 8) {
                                infoRow("State", info.state ?? container.state)
                                if let ip = info.ip { infoRow("IP", ip) }
                                if let pid = info.pid { infoRow("PID", pid) }
                                if let cpu = info.cpu { infoRow("CPU", cpu) }
                                if let mem = info.memory { infoRow("Memory", mem) }
                            }
                            .d4rkCard()
                        }

                        VStack(alignment: .leading, spacing: 8) {
                            Text("Recent Logs")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(D4rkTheme.foreground)

                            if isLoading {
                                ProgressView().tint(D4rkTheme.accent)
                            } else if let logs = detail?.logs, !logs.isEmpty {
                                ScrollView(.horizontal) {
                                    Text(logs.joined(separator: "\n"))
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundStyle(D4rkTheme.foreground)
                                        .textSelection(.enabled)
                                }
                                .padding(10)
                                .background(D4rkTheme.background)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                            } else {
                                Text("No log lines returned.").font(.caption).foregroundStyle(D4rkTheme.muted)
                            }
                        }
                        .d4rkCard()
                    }
                    .padding(16)
                }
            }
            .navigationTitle(container.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .task {
                defer { isLoading = false }
                detail = try? await appState.api.containerLogs(name: container.name)
            }
        }
    }

    private func infoRow(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label).font(.caption).foregroundStyle(D4rkTheme.muted)
            Spacer()
            Text(value).font(.caption.monospaced()).foregroundStyle(D4rkTheme.foreground)
        }
    }

    private func lifecycleButton(_ title: String, icon: String, color: Color, action: @escaping () async -> Void) -> some View {
        Button {
            Task { await action() }
        } label: {
            VStack(spacing: 4) {
                Image(systemName: icon).font(.caption.weight(.semibold))
                Text(title).font(.caption2.weight(.semibold))
            }
            .foregroundStyle(color)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
            .background(color.opacity(0.14))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(color.opacity(0.3), lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 10))
        }
    }

    private func runAction(_ action: String) async {
        busy = true
        defer { busy = false }
        do {
            try await appState.api.routerAction(action: action, params: ["name": container.name])
            feedback = "Sent \(action.replacingOccurrences(of: "container_", with: "")) to \(container.name)."
            detail = try? await appState.api.containerLogs(name: container.name)
        } catch {
            feedback = error.localizedDescription
        }
    }
}
