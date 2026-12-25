import SwiftUI

struct StorageView: View {
    @EnvironmentObject private var appState: AppState

    @State private var data: StorageResponse?
    @State private var isLoading = true
    @State private var errorMessage: String?

    var body: some View {
        ZStack {
            D4rkTheme.background.ignoresSafeArea()

            ScrollView {
                VStack(spacing: 14) {
                    if let errorMessage {
                        Text(errorMessage).font(.caption).foregroundStyle(D4rkTheme.warning).d4rkCard(padding: 12)
                    }

                    if let data {
                        VStack(alignment: .leading, spacing: 10) {
                            Label("Mounted Filesystems (\(data.mounts.count))", systemImage: "internaldrive.fill")
                                .font(.headline)
                                .foregroundStyle(D4rkTheme.foreground)

                            ForEach(data.mounts) { m in
                                VStack(alignment: .leading, spacing: 6) {
                                    HStack {
                                        Text(m.target)
                                            .font(.subheadline.monospaced().weight(.semibold))
                                            .foregroundStyle(D4rkTheme.foreground)
                                        Spacer()
                                        Text("\(Int(m.percent.rounded()))%")
                                            .font(.caption.monospacedDigit().weight(.semibold))
                                            .foregroundStyle(m.percent > 85 ? D4rkTheme.danger : D4rkTheme.cyan)
                                    }
                                    ProgressView(value: min(1.0, max(0.0, m.percent / 100.0)))
                                        .tint(m.percent > 85 ? D4rkTheme.danger : D4rkTheme.accent)
                                    HStack {
                                        Text("\(m.device) (\(m.fs))")
                                            .font(.caption2.monospaced())
                                            .foregroundStyle(D4rkTheme.muted)
                                        Spacer()
                                        Text("\(ByteFormat.bytes(m.used)) / \(ByteFormat.bytes(m.size))")
                                            .font(.caption2.monospaced())
                                            .foregroundStyle(D4rkTheme.muted)
                                    }
                                }
                                .padding(10)
                                .background(D4rkTheme.surface2)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                        }
                        .d4rkCard()

                        if !data.blockDevices.isEmpty {
                            VStack(alignment: .leading, spacing: 8) {
                                Label("Block Devices (\(data.blockDevices.count))", systemImage: "externaldrive.fill")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(D4rkTheme.foreground)
                                ForEach(data.blockDevices) { b in
                                    HStack {
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(b.dev).font(.caption.monospaced().weight(.medium)).foregroundStyle(D4rkTheme.foreground)
                                            Text([b.vendor, b.model, b.mount].compactMap { $0 }.joined(separator: " • "))
                                                .font(.caption2).foregroundStyle(D4rkTheme.muted)
                                        }
                                        Spacer()
                                        if let sz = b.size, sz > 0 {
                                            Text(ByteFormat.bytes(sz)).font(.caption.monospaced()).foregroundStyle(D4rkTheme.accentSoft)
                                        }
                                    }
                                }
                            }
                            .d4rkCard()
                        }

                        if !data.usbDevices.isEmpty {
                            VStack(alignment: .leading, spacing: 8) {
                                Label("USB Devices (\(data.usbDevices.count))", systemImage: "cable.connector.horizontal")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(D4rkTheme.foreground)
                                ForEach(data.usbDevices) { u in
                                    Text([u.product, u.vendor, u.name, u.dev].compactMap { $0 }.joined(separator: " • "))
                                        .font(.caption.monospaced())
                                        .foregroundStyle(D4rkTheme.foreground)
                                }
                            }
                            .d4rkCard()
                        }
                    } else if isLoading {
                        ProgressView("Loading storage...").tint(D4rkTheme.accent).padding(.top, 80)
                    }
                }
                .padding(16)
            }
            .refreshable { await load() }
        }
        .navigationTitle("Storage")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private func load() async {
        defer { isLoading = false }
        errorMessage = nil
        do {
            data = try await appState.api.storage()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
