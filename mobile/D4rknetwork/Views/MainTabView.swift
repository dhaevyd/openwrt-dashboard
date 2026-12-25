import SwiftUI

struct MainTabView: View {
    @EnvironmentObject private var appState: AppState

    var body: some View {
        TabView {
            OverviewView()
                .tabItem {
                    Label("Overview", systemImage: "gauge.with.dots.needle.67percent")
                }

            ClientsView()
                .tabItem {
                    Label("Clients", systemImage: "desktopcomputer")
                }

            NetworkHubView()
                .tabItem {
                    Label("Network", systemImage: "network")
                }

            ShieldView()
                .tabItem {
                    Label("Shield", systemImage: "shield.lefthalf.filled")
                }

            MoreHubView()
                .tabItem {
                    Label("More", systemImage: "square.grid.2x2")
                }
                .badge(appState.unreadAlerts)
        }
        .tint(D4rkTheme.accent)
    }
}
