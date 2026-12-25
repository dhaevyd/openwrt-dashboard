import SwiftUI

@main
struct D4rknetworkApp: App {
    @StateObject private var appState = AppState()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            ZStack {
                if appState.isPaired {
                    MainTabView()
                } else {
                    PairingFlowView()
                }

                if appState.isPaired && appState.isLocked {
                    biometricLockOverlay
                }
            }
            .environmentObject(appState)
            .preferredColorScheme(.dark)
            .tint(D4rkTheme.accent)
            .onChange(of: scenePhase) { _, phase in
                if phase == .background && appState.isPaired && appState.biometricLockEnabled {
                    appState.isLocked = true
                }
            }
        }
    }

    private var biometricLockOverlay: some View {
        ZStack {
            D4rkTheme.background.ignoresSafeArea()
            VStack(spacing: 18) {
                Image(systemName: "faceid")
                    .font(.system(size: 48))
                    .foregroundStyle(D4rkTheme.accent)
                Text("D4rknetwork Locked")
                    .font(.title2.weight(.bold))
                    .foregroundStyle(D4rkTheme.foreground)
                Text("Authenticate to access your router dashboard.")
                    .font(.subheadline)
                    .foregroundStyle(D4rkTheme.muted)
                Button {
                    Task { await appState.unlockWithBiometrics() }
                } label: {
                    Label("Unlock with Face ID", systemImage: "lock.open.fill")
                        .font(.headline)
                        .padding(.horizontal, 24)
                        .padding(.vertical, 12)
                }
                .buttonStyle(.borderedProminent)
            }
            .padding(24)
        }
        .task {
            await appState.unlockWithBiometrics()
        }
    }
}
