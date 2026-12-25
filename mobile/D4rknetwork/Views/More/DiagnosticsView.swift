import SwiftUI

struct DiagnosticsView: View {
    @EnvironmentObject private var appState: AppState

    enum Tool: String, CaseIterable, Identifiable {
        case ping = "ping"
        case traceroute = "traceroute"
        case nslookup = "nslookup"
        var id: String { rawValue }
        var label: String { rawValue.uppercased() }
    }

    @State private var speedResult: SpeedtestResult?
    @State private var runningSpeed = false
    @State private var selectedTool: Tool = .ping
    @State private var target = "1.1.1.1"
    @State private var diagResult: DiagnosticResult?
    @State private var runningTool = false
    @State private var errorMessage: String?

    var body: some View {
        ZStack {
            D4rkTheme.background.ignoresSafeArea()

            ScrollView {
                VStack(spacing: 14) {
                    if let errorMessage {
                        Text(errorMessage)
                            .font(.caption)
                            .foregroundStyle(D4rkTheme.danger)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .d4rkCard(padding: 12)
                    }

                    // Speedtest Card
                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            Label("WAN Speedtest", systemImage: "speedometer")
                                .font(.headline)
                                .foregroundStyle(D4rkTheme.foreground)
                            Spacer()
                            Button {
                                Task { await runSpeed() }
                            } label: {
                                if runningSpeed {
                                    ProgressView().controlSize(.small)
                                } else {
                                    Text("Run Test").font(.caption.weight(.semibold))
                                }
                            }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                            .disabled(runningSpeed)
                        }

                        if let sr = speedResult {
                            HStack(alignment: .firstTextBaseline, spacing: 4) {
                                Text(String(format: "%.1f", sr.downloadMbps))
                                    .font(.system(size: 36, weight: .bold, design: .monospaced))
                                    .foregroundStyle(D4rkTheme.cyan)
                                Text("Mbps")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(D4rkTheme.muted)
                            }
                            HStack(spacing: 12) {
                                miniStat("Latency", sr.latencyMs.map { String(format: "%.1f ms", $0) } ?? "—")
                                miniStat("Jitter", sr.jitterMs.map { String(format: "%.1f ms", $0) } ?? "—")
                                miniStat("Loss", sr.packetLossPct.map { String(format: "%.1f%%", $0) } ?? "—")
                            }
                        } else {
                            Text("Tests downstream throughput via Cloudflare + 5-packet ping probe directly from the router.")
                                .font(.caption)
                                .foregroundStyle(D4rkTheme.muted)
                        }
                    }
                    .d4rkCard()

                    // Router Diagnostic Terminal Card
                    VStack(alignment: .leading, spacing: 12) {
                        Label("Router Network Tools", systemImage: "terminal.fill")
                            .font(.headline)
                            .foregroundStyle(D4rkTheme.foreground)

                        Picker("Tool", selection: $selectedTool) {
                            ForEach(Tool.allCases) { t in Text(t.label).tag(t) }
                        }
                        .pickerStyle(.segmented)

                        HStack(spacing: 8) {
                            TextField(selectedTool == .nslookup ? "example.com or 1.1.1.1" : "IPv4 address (e.g. 1.1.1.1)", text: $target)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .font(.caption.monospaced())
                                .padding(10)
                                .background(D4rkTheme.background)
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(D4rkTheme.border))
                                .clipShape(RoundedRectangle(cornerRadius: 10))

                            Button {
                                Task { await runTool() }
                            } label: {
                                if runningTool {
                                    ProgressView().controlSize(.small)
                                } else {
                                    Text("Run").font(.caption.weight(.semibold))
                                }
                            }
                            .buttonStyle(.borderedProminent)
                            .disabled(runningTool || target.trimmingCharacters(in: .whitespaces).isEmpty)
                        }

                        if let res = diagResult {
                            VStack(alignment: .leading, spacing: 6) {
                                HStack {
                                    StatusPill(
                                        text: (res.success == true) ? "EXIT 0" : "EXIT \(res.exitCode ?? -1)",
                                        color: (res.success == true) ? D4rkTheme.success : D4rkTheme.warning
                                    )
                                    if let ms = res.durationMs {
                                        Text("\(ms) ms").font(.caption2.monospaced()).foregroundStyle(D4rkTheme.muted)
                                    }
                                    Spacer()
                                }
                                ScrollView(.horizontal) {
                                    Text(res.output)
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundStyle(D4rkTheme.foreground)
                                        .textSelection(.enabled)
                                }
                                .padding(10)
                                .background(D4rkTheme.background)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                            }
                        }
                    }
                    .d4rkCard()
                }
                .padding(16)
            }
            .refreshable {
                errorMessage = nil
                if !target.trimmingCharacters(in: .whitespaces).isEmpty {
                    await runTool()
                }
            }
        }
        .navigationTitle("Diagnostics")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func miniStat(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption2).foregroundStyle(D4rkTheme.muted)
            Text(value).font(.caption.monospaced().weight(.semibold)).foregroundStyle(D4rkTheme.foreground)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func runSpeed() async {
        runningSpeed = true
        errorMessage = nil
        defer { runningSpeed = false }
        do {
            speedResult = try await appState.api.runSpeedtest()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func runTool() async {
        runningTool = true
        errorMessage = nil
        defer { runningTool = false }
        do {
            diagResult = try await appState.api.runDiagnostic(
                tool: selectedTool.rawValue,
                target: target.trimmingCharacters(in: .whitespacesAndNewlines)
            )
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
