import SwiftUI

/// Unified Privacy & Security tab combining VPN (tunnels + policy routing), AdGuard Home, and Pi-hole.
struct ShieldView: View {
    enum Mode: String, CaseIterable, Identifiable {
        case vpn = "VPN"
        case adguard = "AdGuard"
        case pihole = "Pi-hole"
        var id: String { rawValue }
    }

    @State private var mode: Mode = .vpn

    var body: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()
                VStack(spacing: 0) {
                    Picker("Shield", selection: $mode) {
                        ForEach(Mode.allCases) { m in
                            Text(m.rawValue).tag(m)
                        }
                    }
                    .pickerStyle(.segmented)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)

                    switch mode {
                    case .vpn:
                        VPNContentView()
                    case .adguard:
                        AdGuardContentView()
                    case .pihole:
                        PiholeContentView()
                    }
                }
            }
            .navigationTitle("Shield")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}
