import SwiftUI

struct VPNContentView: View {
    @EnvironmentObject private var appState: AppState

    @State private var status: VPNStatusResponse?
    @State private var profiles: [VPNProfile] = []
    @State private var policies: [VPNPolicy] = []
    @State private var isLoading = true
    @State private var busyProfileId: String?
    @State private var errorMessage: String?

    private var isConnected: Bool {
        status?.connected == true || status?.status?.lowercased() == "connected"
    }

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

                // Tunnel status hero
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Label(
                            isConnected ? "VPN Tunnel Active" : "VPN Disconnected",
                            systemImage: isConnected ? "lock.shield.fill" : "shield.slash"
                        )
                        .font(.headline)
                        .foregroundStyle(D4rkTheme.foreground)
                        Spacer()
                        StatusPill(
                            text: isConnected ? "CONNECTED" : "OFF",
                            color: isConnected ? D4rkTheme.success : D4rkTheme.muted
                        )
                    }

                    if let activeName = status?.activeProfileName {
                        Text("Profile: \(activeName)")
                            .font(.subheadline)
                            .foregroundStyle(D4rkTheme.accentSoft)
                    }
                    if let endpoint = status?.endpoint {
                        Text(endpoint)
                            .font(.caption.monospaced())
                            .foregroundStyle(D4rkTheme.muted)
                    }

                    if let rx = status?.rxBytes, let tx = status?.txBytes {
                        HStack(spacing: 12) {
                            Label("RX \(ByteFormat.bytes(rx))", systemImage: "arrow.down")
                                .font(.caption.monospaced())
                                .foregroundStyle(D4rkTheme.success)
                            Label("TX \(ByteFormat.bytes(tx))", systemImage: "arrow.up")
                                .font(.caption.monospaced())
                                .foregroundStyle(D4rkTheme.accentSoft)
                        }
                    }

                    if isConnected {
                        Button(role: .destructive) {
                            Task { await disconnect() }
                        } label: {
                            Text("Disconnect Tunnel")
                                .font(.subheadline.weight(.semibold))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 10)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(D4rkTheme.danger)
                    }
                }
                .d4rkCard()

                // Profiles list
                VStack(alignment: .leading, spacing: 10) {
                    Text("Profiles (\(profiles.count))")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(D4rkTheme.foreground)

                    if isLoading && profiles.isEmpty {
                        ProgressView().tint(D4rkTheme.accent)
                    } else if profiles.isEmpty {
                        Text("No VPN profiles configured on the router yet.")
                            .font(.caption)
                            .foregroundStyle(D4rkTheme.muted)
                    } else {
                        ForEach(profiles) { profile in
                            let active = profile.active == true || profile.id == status?.activeProfileId
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(profile.name)
                                        .font(.subheadline.weight(.medium))
                                        .foregroundStyle(D4rkTheme.foreground)
                                    Text([profile.protocolType?.uppercased(), profile.provider, profile.region].compactMap { $0 }.joined(separator: " • "))
                                        .font(.caption)
                                        .foregroundStyle(D4rkTheme.muted)
                                }
                                Spacer()
                                if active {
                                    StatusPill(text: "ACTIVE", color: D4rkTheme.success)
                                } else {
                                    Button {
                                        Task { await connect(profile.id) }
                                    } label: {
                                        if busyProfileId == profile.id {
                                            ProgressView().controlSize(.small)
                                        } else {
                                            Text("Connect")
                                                .font(.caption.weight(.semibold))
                                        }
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .controlSize(.small)
                                    .disabled(busyProfileId != nil)
                                }
                            }
                            .padding(.vertical, 6)
                        }
                    }
                }
                .d4rkCard()

                // Policy Routing (pbr)
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Label("Policy Routing (\(policies.count))", systemImage: "arrow.triangle.branch")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(D4rkTheme.foreground)
                        Spacer()
                    }

                    if policies.isEmpty {
                        Text("No per-device VPN routing policies configured.")
                            .font(.caption)
                            .foregroundStyle(D4rkTheme.muted)
                    } else {
                        ForEach(policies) { pol in
                            HStack(spacing: 10) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(pol.name ?? pol.scopeValue ?? pol.id)
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(D4rkTheme.foreground)
                                    Text("\(pol.scopeType ?? "scope"): \(pol.scopeValue ?? "*") → \(pol.target ?? "vpn")")
                                        .font(.caption2.monospaced())
                                        .foregroundStyle(D4rkTheme.muted)
                                }
                                Spacer()
                                if let fb = pol.fallback {
                                    StatusPill(
                                        text: fb.uppercased(),
                                        color: fb.lowercased() == "block" ? D4rkTheme.danger : D4rkTheme.accentSoft
                                    )
                                }
                                Button(role: .destructive) {
                                    Task { await deletePolicy(pol.id) }
                                } label: {
                                    Image(systemName: "trash").font(.caption).foregroundStyle(D4rkTheme.danger)
                                }
                            }
                            .padding(.vertical, 4)
                        }
                    }
                }
                .d4rkCard()
            }
            .padding(16)
        }
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        defer { isLoading = false }
        errorMessage = nil
        async let st = appState.api.vpnStatus()
        async let pr = appState.api.vpnProfiles()
        async let po = appState.api.vpnPolicies()
        status = try? await st
        profiles = (try? await pr) ?? []
        policies = (try? await po) ?? []
    }

    private func connect(_ profileId: String) async {
        busyProfileId = profileId
        defer { busyProfileId = nil }
        errorMessage = nil
        do {
            try await appState.api.vpnConnect(profileId: profileId)
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func disconnect() async {
        errorMessage = nil
        do {
            try await appState.api.vpnDisconnect()
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func deletePolicy(_ id: String) async {
        do {
            try await appState.api.vpnDeletePolicy(id: id)
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
