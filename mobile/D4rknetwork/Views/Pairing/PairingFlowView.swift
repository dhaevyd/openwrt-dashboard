import SwiftUI

struct PairingFlowView: View {
    @EnvironmentObject private var appState: AppState

    @State private var showScanner = false
    @State private var showManualEntry = false
    @State private var serverURL = "http://192.168.1.1:3000"
    @State private var manualCode = ""

    /// Decorative sample D4rkOrbit glyph shown on the welcome hero.
    private var heroGlyphBits: [UInt8] {
        D4rkOrbitCodec.encodeBits(
            payload: D4rkOrbitPayload(serverURL: "https://dash.d4rk.net", glyphSecret: "d42c02b1a5f09e73")
        ) ?? []
    }

    var body: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()

                ScrollView {
                    VStack(spacing: 24) {
                        Spacer(minLength: 16)

                        // Hero D4rkOrbit visual emblem
                        VStack(spacing: 16) {
                            D4rkOrbitGlyphView(bits: heroGlyphBits)
                                .frame(width: 148, height: 148)
                                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 24, style: .continuous)
                                        .stroke(D4rkTheme.accent.opacity(0.45), lineWidth: 1.5)
                                )
                                .shadow(color: D4rkTheme.accent.opacity(0.28), radius: 22, y: 8)

                            VStack(spacing: 6) {
                                Text("D4rknetwork")
                                    .font(.largeTitle.weight(.bold))
                                    .foregroundStyle(D4rkTheme.foreground)

                                Text("Router Telemetry & VPN Control")
                                    .font(.subheadline)
                                    .foregroundStyle(D4rkTheme.muted)
                            }
                        }

                        // Step instructions card
                        VStack(alignment: .leading, spacing: 12) {
                            Label("Pair via D4rkOrbit Glyph", systemImage: "viewfinder.circle.fill")
                                .font(.headline)
                                .foregroundStyle(D4rkTheme.foreground)

                            Text("Open Settings → Mobile App in your D4rknetwork web dashboard and generate a single-use D4rkOrbit optical pairing glyph.")
                                .font(.subheadline)
                                .foregroundStyle(D4rkTheme.muted)
                                .fixedSize(horizontal: false, vertical: true)

                            HStack(spacing: 8) {
                                StatusPill(text: "10-Ring Orbital Code", color: D4rkTheme.accentSoft)
                                StatusPill(text: "Keychain Token", color: D4rkTheme.success)
                            }
                        }
                        .d4rkCard()

                        if let err = appState.pairingError {
                            HStack(spacing: 10) {
                                Image(systemName: "exclamationmark.triangle.fill")
                                    .foregroundStyle(D4rkTheme.danger)
                                Text(err)
                                    .font(.caption)
                                    .foregroundStyle(D4rkTheme.danger)
                                Spacer()
                            }
                            .padding(12)
                            .background(D4rkTheme.danger.opacity(0.12))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12).stroke(D4rkTheme.danger.opacity(0.3))
                            )
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                        }

                        // Primary actions
                        VStack(spacing: 12) {
                            Button {
                                showScanner = true
                            } label: {
                                HStack(spacing: 10) {
                                    if appState.isPairing {
                                        ProgressView().tint(.white)
                                    } else {
                                        Image(systemName: "camera.viewfinder")
                                            .font(.headline)
                                    }
                                    Text(appState.isPairing ? "Authenticating iPhone..." : "Scan D4rkOrbit Glyph")
                                        .font(.headline)
                                }
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 15)
                                .background(D4rkTheme.accent)
                                .foregroundStyle(.white)
                                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                            }
                            .disabled(appState.isPairing)

                            Button {
                                showManualEntry = true
                            } label: {
                                HStack(spacing: 8) {
                                    Image(systemName: "keyboard")
                                    Text("Enter Pairing Code Manually")
                                        .font(.subheadline.weight(.medium))
                                }
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 13)
                                .background(D4rkTheme.surface)
                                .foregroundStyle(D4rkTheme.foreground)
                                .overlay(
                                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                                        .stroke(D4rkTheme.border, lineWidth: 1)
                                )
                                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                            }
                            .disabled(appState.isPairing)
                        }
                    }
                    .padding(20)
                }
            }
            .fullScreenCover(isPresented: $showScanner) {
                D4rkOrbitScannerView { payload in
                    Task { await appState.pairWithGlyph(payload) }
                }
            }
            .sheet(isPresented: $showManualEntry) {
                manualEntrySheet
            }
        }
    }

    private var manualEntrySheet: some View {
        NavigationStack {
            ZStack {
                D4rkTheme.background.ignoresSafeArea()
                Form {
                    Section("Dashboard Server") {
                        TextField("http://192.168.1.10:3000", text: $serverURL)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .font(.system(.body, design: .monospaced))
                    }
                    Section("Single-Use Pairing Code") {
                        TextField("D4RK-XXXX-XXXX", text: $manualCode)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .font(.system(.title3, design: .monospaced).weight(.semibold))
                    }
                    Section {
                        Button {
                            showManualEntry = false
                            Task { await appState.pairManually(serverURL: serverURL, code: manualCode) }
                        } label: {
                            HStack {
                                Spacer()
                                Text("Pair iPhone")
                                    .font(.headline)
                                Spacer()
                            }
                        }
                        .disabled(serverURL.trimmingCharacters(in: .whitespaces).isEmpty || manualCode.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
                .scrollContentBackground(.hidden)
            }
            .navigationTitle("Manual Pairing")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { showManualEntry = false }
                }
            }
        }
        .presentationDetents([.medium])
    }
}
