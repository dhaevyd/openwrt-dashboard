import Foundation
import LocalAuthentication
import SwiftUI

@MainActor
final class AppState: ObservableObject {
    @Published var credentials: PairedCredentials?
    @Published var bootstrap: BootstrapResponse?
    @Published var unreadAlerts: Int = 0
    @Published var isPairing = false
    @Published var pairingError: String?

    // Optional Face ID / Touch ID lock
    @Published var biometricLockEnabled: Bool {
        didSet { UserDefaults.standard.set(biometricLockEnabled, forKey: "d4rk_biometric_lock") }
    }
    @Published var isLocked: Bool = false

    let api: APIClient

    init() {
        let saved = KeychainStore.load()
        let lockPref = UserDefaults.standard.bool(forKey: "d4rk_biometric_lock")
        self.credentials = saved
        self.biometricLockEnabled = lockPref
        self.isLocked = (saved != nil && lockPref)
        self.api = APIClient(credentials: saved)

        if saved != nil {
            Task { await refreshBootstrap() }
        }
    }

    var isPaired: Bool { credentials != nil }

    func unlockWithBiometrics() async {
        let ctx = LAContext()
        var err: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else {
            isLocked = false
            return
        }
        do {
            let ok = try await ctx.evaluatePolicy(
                .deviceOwnerAuthentication,
                localizedReason: "Unlock D4rknetwork Router Dashboard"
            )
            if ok { isLocked = false }
        } catch {
            // Stay locked on cancel/failure
        }
    }

    func pairWithGlyph(_ payload: D4rkOrbitPayload) async {
        await performPairing(serverURL: payload.serverURL, glyphSecret: payload.glyphSecret, code: nil)
    }

    func pairManually(serverURL: String, code: String) async {
        await performPairing(serverURL: serverURL, glyphSecret: nil, code: code)
    }

    private func performPairing(serverURL: String, glyphSecret: String?, code: String?) async {
        isPairing = true
        pairingError = nil
        defer { isPairing = false }

        do {
            let creds = try await api.claimPairing(
                serverURL: serverURL,
                glyphSecret: glyphSecret,
                code: code
            )
            try KeychainStore.save(creds)
            self.credentials = creds
            self.isLocked = false
            await refreshBootstrap()
        } catch {
            self.pairingError = error.localizedDescription
        }
    }

    func refreshBootstrap() async {
        do {
            let info = try await api.bootstrap()
            self.bootstrap = info
            if let notif = try? await api.notifications() {
                self.unreadAlerts = notif.unreadCount
            }
        } catch APIError.unauthorized {
            unpair()
        } catch {
            // Keep session on transient offline errors
        }
    }

    func unpair() {
        KeychainStore.clear()
        credentials = nil
        bootstrap = nil
        unreadAlerts = 0
        isLocked = false
        Task { await api.updateCredentials(nil) }
    }
}
