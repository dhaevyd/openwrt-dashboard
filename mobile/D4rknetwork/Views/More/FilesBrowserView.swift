import SwiftUI

struct FilesBrowserView: View {
    @EnvironmentObject private var appState: AppState

    @State private var currentPath = "/"
    @State private var listing: FilesListResponse?
    @State private var viewingFile: (name: String, content: String)?
    @State private var showUnlockPrompt = false
    @State private var unlockPassword = ""
    @State private var isLoading = true
    @State private var errorMessage: String?

    var body: some View {
        ZStack {
            D4rkTheme.background.ignoresSafeArea()

            VStack(spacing: 0) {
                // Path breadcrumb + drive chips
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        if currentPath != "/" {
                            Button {
                                navigateUp()
                            } label: {
                                Image(systemName: "arrow.uturn.left")
                                    .font(.caption.weight(.semibold))
                                    .padding(6)
                                    .background(D4rkTheme.surface2)
                                    .clipShape(RoundedRectangle(cornerRadius: 6))
                            }
                        }
                        Text(currentPath)
                            .font(.caption.monospaced())
                            .foregroundStyle(D4rkTheme.foreground)
                            .lineLimit(1)
                        Spacer()
                        Button {
                            showUnlockPrompt = true
                        } label: {
                            Image(systemName: (listing?.unlockedFor ?? 0) > 0 ? "lock.open.fill" : "lock.fill")
                                .font(.caption)
                                .foregroundStyle((listing?.unlockedFor ?? 0) > 0 ? D4rkTheme.success : D4rkTheme.warning)
                        }
                    }

                    if let drives = listing?.drives, !drives.isEmpty {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                ForEach(drives) { d in
                                    Button {
                                        currentPath = d.path
                                        Task { await load() }
                                    } label: {
                                        Text(d.label ?? d.path)
                                            .font(.caption2.monospaced())
                                            .padding(.horizontal, 8)
                                            .padding(.vertical, 4)
                                            .background(currentPath.hasPrefix(d.path) ? D4rkTheme.accent.opacity(0.22) : D4rkTheme.surface)
                                            .foregroundStyle(D4rkTheme.foreground)
                                            .clipShape(Capsule())
                                    }
                                }
                            }
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(D4rkTheme.surface)

                if let errorMessage {
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundStyle(D4rkTheme.danger)
                        .padding(10)
                }

                if isLoading && listing == nil {
                    Spacer()
                    ProgressView("Listing files...").tint(D4rkTheme.accent)
                    Spacer()
                } else {
                    List {
                        ForEach(listing?.entries ?? []) { entry in
                            Button {
                                handleTap(entry)
                            } label: {
                                HStack(spacing: 10) {
                                    Image(systemName: entry.type == "dir" ? "folder.fill" : "doc.text")
                                        .foregroundStyle(entry.type == "dir" ? D4rkTheme.accentSoft : D4rkTheme.muted)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(entry.name)
                                            .font(.subheadline.monospaced())
                                            .foregroundStyle(D4rkTheme.foreground)
                                        if let sz = entry.size, entry.type != "dir" {
                                            Text(ByteFormat.bytes(sz))
                                                .font(.caption2.monospaced())
                                                .foregroundStyle(D4rkTheme.muted)
                                        }
                                    }
                                    Spacer()
                                    if entry.locked == true {
                                        Image(systemName: "lock.fill").font(.caption2).foregroundStyle(D4rkTheme.warning)
                                    }
                                    if entry.type == "dir" {
                                        Image(systemName: "chevron.right").font(.caption2).foregroundStyle(D4rkTheme.muted)
                                    }
                                }
                            }
                            .listRowBackground(D4rkTheme.surface)
                        }
                    }
                    .scrollContentBackground(.hidden)
                    .refreshable { await load() }
                }
            }
        }
        .navigationTitle("Router Files")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .alert("Unlock Protected Files", isPresented: $showUnlockPrompt) {
            SecureField("Router root password", text: $unlockPassword)
            Button("Unlock (10 min)") {
                Task {
                    try? await appState.api.fileOperation(op: "unlock", password: unlockPassword)
                    unlockPassword = ""
                    await load()
                }
            }
            Button("Cancel", role: .cancel) { unlockPassword = "" }
        }
        .sheet(isPresented: Binding(get: { viewingFile != nil }, set: { if !$0 { viewingFile = nil } })) {
            if let f = viewingFile {
                NavigationStack {
                    ZStack {
                        D4rkTheme.background.ignoresSafeArea()
                        ScrollView {
                            Text(f.content)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(D4rkTheme.foreground)
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(14)
                        }
                    }
                    .navigationTitle(f.name)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) { Button("Done") { viewingFile = nil } }
                    }
                }
            }
        }
    }

    private func handleTap(_ entry: FilesListResponse.FileEntry) {
        let nextPath = currentPath == "/" ? "/\(entry.name)" : "\(currentPath)/\(entry.name)"
        if entry.type == "dir" {
            currentPath = nextPath
            Task { await load() }
        } else {
            Task {
                do {
                    let text = try await appState.api.readTextFile(path: nextPath)
                    viewingFile = (entry.name, text)
                } catch {
                    errorMessage = error.localizedDescription
                }
            }
        }
    }

    private func navigateUp() {
        let comps = currentPath.split(separator: "/")
        if comps.count <= 1 { currentPath = "/" }
        else { currentPath = "/" + comps.dropLast().joined(separator: "/") }
        Task { await load() }
    }

    private func load() async {
        isLoading = true
        defer { isLoading = false }
        errorMessage = nil
        do {
            listing = try await appState.api.listFiles(path: currentPath)
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
