import Foundation

// MARK: - Pairing & Bootstrap

struct PairClaimResponse: Codable, Sendable {
    let ok: Bool
    let serverName: String
    let deviceId: String
    let username: String
    let accessToken: String
    let accessTokenExpiresAt: String
    let refreshToken: String
}

struct TokenRefreshResponse: Codable, Sendable {
    let ok: Bool
    let accessToken: String
    let accessTokenExpiresAt: String
}

struct BootstrapResponse: Codable, Sendable {
    let serverName: String
    let version: String
    let platform: String
    let capabilities: Capabilities
    let device: PairedDeviceInfo?
    let serverTime: String?

    struct Capabilities: Codable, Sendable {
        let adguard: Bool
        let pihole: Bool
        let vpn: Bool
    }
}

struct PairedDeviceInfo: Codable, Sendable, Identifiable {
    let id: String
    let name: String
    let model: String
    let osVersion: String
    let username: String
    let pairedAt: String
    let lastSeenAt: String
}

// MARK: - Overview (`/api/overview`)

struct OverviewResponse: Codable, Sendable {
    let board: BoardInfo?
    let info: SystemInfo?
    let wan: InterfaceInfo?
    let lan: InterfaceInfo?
    let portStatus: [PortStatus]?
    let wifi: [WifiRadio]?
    let wifiClients: [WifiClientAssoc]?
    let agStats: AdGuardStatsSummary?
    let piholeStats: PiholeResponse?
    let adguardConfigured: Bool?
    let adguardEnabled: Bool?
    let piholeConfigured: Bool?
    let piholeEnabled: Bool?
    let hints: [String: HostHint]?
    let clientOverrides: [String: ClientOverride]?
    let tempRaw: TempRaw?

    struct BoardInfo: Codable, Sendable {
        let hostname: String?
        let model: String?
        let kernel: String?
        let release: ReleaseInfo?

        struct ReleaseInfo: Codable, Sendable {
            let distribution: String?
            let version: String?
            let description: String?
        }
    }

    struct SystemInfo: Codable, Sendable {
        let uptime: Int?
        let load: [Int]?
        let memory: MemoryInfo?

        struct MemoryInfo: Codable, Sendable {
            let total: Int64?
            let free: Int64?
            let available: Int64?
            let buffered: Int64?
            let cached: Int64?
        }
    }

    struct InterfaceInfo: Codable, Sendable {
        let interface: String?
        let device: String?
        let l3Device: String?
        let up: Bool?
        let uptime: Int?
        let proto: String?
        let ipv4Address: [IPv4Address]?
        let dnsServer: [String]?

        enum CodingKeys: String, CodingKey {
            case interface, device, up, uptime, proto
            case l3Device = "l3_device"
            case ipv4Address = "ipv4-address"
            case dnsServer = "dns-server"
        }

        struct IPv4Address: Codable, Sendable {
            let address: String?
            let mask: Int?
        }
    }

    struct PortStatus: Codable, Sendable, Identifiable {
        var id: String { name }
        let name: String
        let type: String
        let up: Bool
        let carrier: Bool?
        let speed: Int?
        let duplex: Bool?
    }

    struct WifiRadio: Codable, Sendable, Identifiable {
        var id: String { dev ?? ssid ?? UUID().uuidString }
        let dev: String?
        let band: String?
        let ssid: String?
        let channel: Int?
        let txpower: Int?
        let quality: Int?
        let qualityMax: Int?
        let bitrate: Int?

        enum CodingKeys: String, CodingKey {
            case dev, band, ssid, channel, txpower, quality, bitrate
            case qualityMax = "quality_max"
        }
    }

    struct WifiClientAssoc: Codable, Sendable, Identifiable {
        var id: String { "\(dev ?? "")-\(mac)" }
        let dev: String?
        let band: String?
        let mac: String
        let signal: Int?
        let noise: Int?
        let rxRate: Int?
        let txRate: Int?
    }

    struct HostHint: Codable, Sendable {
        let name: String?
        let ipaddrs: [String]?
    }

    struct ClientOverride: Codable, Sendable {
        let hostname: String?
        let deviceType: String?
    }

    struct TempRaw: Codable, Sendable {
        let data: String?
    }

    var temperatureCelsius: Double? {
        guard let raw = tempRaw?.data?.trimmingCharacters(in: .whitespacesAndNewlines),
              let milli = Double(raw) else { return nil }
        return milli > 1000 ? milli / 1000.0 : milli
    }

    var memoryUsedFraction: Double {
        guard let mem = info?.memory, let total = mem.total, total > 0 else { return 0 }
        let avail = mem.available ?? ((mem.free ?? 0) + (mem.buffered ?? 0) + (mem.cached ?? 0))
        let used = max(0, total - avail)
        return min(1.0, Double(used) / Double(total))
    }

    var loadAverage1m: Double? {
        guard let raw = info?.load?.first else { return nil }
        return Double(raw) / 65536.0
    }
}

// MARK: - Bandwidth, Ping & ISP

enum BandwidthRange: String, CaseIterable, Identifiable {
    case live, oneHour = "1h", sixHours = "6h", oneDay = "24h", oneWeek = "1w", oneMonth = "1m"
    var id: String { rawValue }
    var label: String {
        switch self {
        case .live: return "Live"
        case .oneHour: return "1h"
        case .sixHours: return "6h"
        case .oneDay: return "24h"
        case .oneWeek: return "1w"
        case .oneMonth: return "1m"
        }
    }
}

struct BandwidthResponse: Codable, Sendable {
    let range: String?
    let samples: [BandwidthSample]
}

struct BandwidthSample: Codable, Sendable, Identifiable {
    var id: Double { ts }
    let ts: Double
    let rx: Double
    let tx: Double
    let latencyMs: Double?
}

struct PingResponse: Codable, Sendable {
    let targets: [PingTarget]
}

struct PingTarget: Codable, Sendable, Identifiable {
    var id: String { host }
    let name: String
    let host: String
    let ms: Double?
    let ok: Bool
}

struct ISPInfo: Codable, Sendable {
    let ip: String?
    let isp: String?
    let org: String?
    let city: String?
    let country: String?
}

// MARK: - Clients (`/api/router/clients`)

struct ClientsResponse: Codable, Sendable {
    let clients: [RouterClient]
}

struct RouterClient: Codable, Sendable, Identifiable {
    var id: String { mac.isEmpty ? ip : mac }
    let mac: String
    let ip: String
    let hostname: String
    let expires: Int?
    let wifi: Bool

    enum CodingKeys: String, CodingKey {
        case mac, ip, hostname, expires, wifi
    }

    init(mac: String, ip: String, hostname: String, expires: Int?, wifi: Bool) {
        self.mac = mac
        self.ip = ip
        self.hostname = hostname
        self.expires = expires
        self.wifi = wifi
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        mac = (try? c.decode(String.self, forKey: .mac)) ?? ""
        ip = (try? c.decode(String.self, forKey: .ip)) ?? ""
        hostname = (try? c.decode(String.self, forKey: .hostname)) ?? ""
        wifi = (try? c.decode(Bool.self, forKey: .wifi)) ?? false

        if let intVal = try? c.decode(Int.self, forKey: .expires) {
            expires = intVal
        } else if let dblVal = try? c.decode(Double.self, forKey: .expires) {
            expires = Int(dblVal)
        } else if let strVal = try? c.decode(String.self, forKey: .expires), let parsed = Int(strVal) {
            expires = parsed
        } else {
            // Tolerate `expires: false` returned for static/infinite OpenWrt leases
            expires = nil
        }
    }
}

/// Merged view of DHCP client + Wi-Fi radio telemetry + display overrides.
struct EnrichedClient: Identifiable, Sendable {
    var id: String { mac.isEmpty ? ip : mac }
    let mac: String
    let ip: String
    let hostname: String
    let wifi: Bool
    let band: String?
    let radioDev: String?
    let signal: Int?
    let rxRateKbps: Int?
    let txRateKbps: Int?
    let expires: Int?
}

// MARK: - Network & Firewall (`/api/router/network`, UCI firewall)

struct NetworkDumpResponse: Codable, Sendable {
    let interfaces: [OverviewResponse.InterfaceInfo]
    let routes: [NetworkRoute]?
}

struct NetworkRoute: Codable, Sendable, Identifiable {
    var id: String { "\(target ?? "")-\(nexthop ?? "")-\(interface ?? "")" }
    let target: String?
    let mask: Int?
    let nexthop: String?
    let interface: String?
    let metric: Int?
}

struct PortForwardRule: Identifiable, Sendable {
    let id: String // UCI section id
    let name: String
    let proto: String
    let srcDport: String
    let destIP: String
    let destPort: String
    let enabled: Bool
}

struct FirewallRuleItem: Identifiable, Sendable {
    let id: String
    let name: String
    let src: String
    let dest: String
    let target: String
    let proto: String
    let enabled: Bool
}

// MARK: - AdGuard & Pi-hole

struct AdGuardStatsResponse: Codable, Sendable {
    let enabled: Bool
    let configured: Bool
    let stats: AdGuardStatsSummary?
    let status: AdGuardStatus?
}

struct AdGuardStatsSummary: Codable, Sendable {
    let numDnsQueries: Int?
    let numBlockedFiltering: Int?
    let avgProcessingTime: Double?
    let dnsQueries: [Int]?
    let blockedFiltering: [Int]?
    let topQueriedDomains: [[String: Int]]?
    let topBlockedDomains: [[String: Int]]?

    enum CodingKeys: String, CodingKey {
        case numDnsQueries = "num_dns_queries"
        case numBlockedFiltering = "num_blocked_filtering"
        case avgProcessingTime = "avg_processing_time"
        case dnsQueries = "dns_queries"
        case blockedFiltering = "blocked_filtering"
        case topQueriedDomains = "top_queried_domains"
        case topBlockedDomains = "top_blocked_domains"
    }

    var blockRatio: Double {
        guard let q = numDnsQueries, q > 0, let b = numBlockedFiltering else { return 0 }
        return Double(b) / Double(q)
    }

    var avgMs: Double? {
        guard let sec = avgProcessingTime else { return nil }
        return sec * 1000.0
    }
}

struct AdGuardStatus: Codable, Sendable {
    let running: Bool?
    let protectionEnabled: Bool?
    let version: String?

    enum CodingKeys: String, CodingKey {
        case running
        case protectionEnabled = "protection_enabled"
        case version
    }
}

struct PiholeResponse: Codable, Sendable {
    let configured: Bool?
    let enabled: Bool?
    let reachable: Bool?
    let blocking: Bool?
    let totalQueries: Int?
    let blockedQueries: Int?
    let blockedPct: Double?
    let domainsBlocked: Int?
    let clientsActive: Int?
    let topDomains: [PiholeTopDomain]?
    let queries: [PiholeQuery]?
    let error: String?

    struct PiholeTopDomain: Codable, Sendable, Identifiable {
        var id: String { domain }
        let domain: String
        let count: Int
    }

    struct PiholeQuery: Codable, Sendable, Identifiable {
        var id: String { "\(time ?? "")-\(domain ?? "")-\(client ?? "")" }
        let time: String?
        let domain: String?
        let client: String?
        let status: String?
        let blocked: Bool?
    }
}

// MARK: - VPN (`/api/vpn/*`)

struct VPNStatusResponse: Codable, Sendable {
    let status: String?
    let connected: Bool?
    let activeProfileId: String?
    let activeProfileName: String?
    let interface: String?
    let endpoint: String?
    let rxBytes: Int64?
    let txBytes: Int64?

    enum CodingKeys: String, CodingKey {
        case status, connected, interface, endpoint
        case activeProfileId = "active_profile_id"
        case activeProfileName = "active_profile_name"
        case rxBytes = "rx_bytes"
        case txBytes = "tx_bytes"
    }
}

struct VPNProfile: Codable, Sendable, Identifiable {
    let id: String
    let name: String
    let protocolType: String?
    let provider: String?
    let region: String?
    let active: Bool?

    enum CodingKeys: String, CodingKey {
        case id, name, provider, region, active
        case protocolType = "protocol"
    }
}

struct VPNProfilesResponse: Codable, Sendable {
    let profiles: [VPNProfile]?
}

struct VPNPolicy: Codable, Sendable, Identifiable {
    let id: String
    let name: String?
    let scopeType: String?
    let scopeValue: String?
    let target: String?
    let fallback: String?
    let enabled: Bool?

    enum CodingKeys: String, CodingKey {
        case id, name, target, fallback, enabled
        case scopeType = "scope_type"
        case scopeValue = "scope_value"
    }
}

struct VPNPoliciesResponse: Codable, Sendable {
    let policies: [VPNPolicy]?
}

// MARK: - Activity: Insights & Syslog

struct InsightsResponse: Codable, Sendable {
    let available: Bool
    let summary: Summary
    let topDestinations: [TopDest]
    let topClients: [TopClient]
    let topApps: [TopApp]
    let geoPoints: [GeoPoint]
    let flows: [InsightFlow]

    struct Summary: Codable, Sendable {
        let total: Int
        let allowed: Int
        let blocked: Int
        let low: Int
        let suspicious: Int
        let concerning: Int
        let avgMs: Double?
    }

    struct TopDest: Codable, Sendable, Identifiable {
        var id: String { domain }
        let domain: String
        let rootDomain: String
        let count: Int
        let countryCode: String?
    }

    struct TopClient: Codable, Sendable, Identifiable {
        var id: String { client }
        let client: String
        let count: Int
    }

    struct TopApp: Codable, Sendable, Identifiable {
        var id: String { label }
        let label: String
        let domain: String
        let count: Int
    }

    struct GeoPoint: Codable, Sendable, Identifiable {
        var id: String { countryCode }
        let countryCode: String
        let country: String
        let lat: Double
        let lon: Double
        let count: Int
    }
}

struct InsightFlow: Codable, Sendable, Identifiable {
    let id: String
    let time: String
    let source: String
    let client: String
    let clientIp: String
    let domain: String
    let destination: String
    let country: String?
    let countryCode: String?
    let service: String
    let app: String
    let risk: String
    let action: String
    let bytes: Int64?
    let elapsedMs: Double?
    let reason: String
}

struct SyslogResponse: Codable, Sendable {
    let entries: [SyslogEntry]
    let stats: SyslogStats?

    struct SyslogStats: Codable, Sendable {
        let total: Int?
        let critical: Int?
        let errors: Int?
        let warnings: Int?
        let reboots: Int?
    }
}

struct SyslogEntry: Codable, Sendable, Identifiable {
    var id: String { "\(ts)-\(line.prefix(36))" }
    let ts: String
    let severity: String
    let source: String?
    let line: String
}

// MARK: - Diagnostics, Speedtest & RF Scan

struct DiagnosticResult: Codable, Sendable {
    let tool: String
    let target: String
    let output: String
    let exitCode: Int?
    let durationMs: Int?
    let success: Bool?
}

struct SpeedtestResult: Codable, Sendable {
    let ok: Bool
    let downloadMbps: Double
    let bytesDownloaded: Int64?
    let durationMs: Int?
    let latencyMs: Double?
    let jitterMs: Double?
    let packetLossPct: Double?
    let target: String?
    let testedAt: String?
    let error: String?
}

struct RFScanResponse: Codable, Sendable {
    let available: Bool
    let networks: [RFNetwork]
    let channels: [RFChannel]
    let scannedAt: String?

    struct RFNetwork: Codable, Sendable, Identifiable {
        var id: String { bssid }
        let bssid: String
        let ssid: String
        let channel: Int
        let frequency: Int
        let signal: Int
        let quality: Int
        let band: String
        let encryption: String
    }

    struct RFChannel: Codable, Sendable, Identifiable {
        var id: String { "\(band)-\(channel)" }
        let band: String
        let channel: Int
        let count: Int
        let maxSignal: Int
    }
}

// MARK: - Storage, Containers & Files

struct StorageResponse: Codable, Sendable {
    let mounts: [MountPoint]
    let blockDevices: [BlockDevice]
    let usbDevices: [USBDevice]
    let updatedAt: String?

    struct MountPoint: Codable, Sendable, Identifiable {
        var id: String { "\(device)-\(target)" }
        let target: String
        let device: String
        let fs: String
        let used: Int64
        let free: Int64
        let size: Int64
        let percent: Double
    }

    struct BlockDevice: Codable, Sendable, Identifiable {
        var id: String { dev }
        let dev: String
        let vendor: String?
        let model: String?
        let size: Int64?
        let removable: Bool?
        let type: String?
        let mount: String?
    }

    struct USBDevice: Codable, Sendable, Identifiable {
        var id: String { "\(name ?? "")-\(product ?? "")-\(vendor ?? "")-\(dev ?? UUID().uuidString)" }
        let name: String?
        let product: String?
        let vendor: String?
        let dev: String?
    }
}

struct ContainerItem: Identifiable, Sendable {
    var id: String { name }
    let name: String
    let state: String
}

struct ContainerLogsResponse: Codable, Sendable {
    let ok: Bool
    let name: String
    let info: ContainerInfo
    let logs: [String]
    let fetchedAt: String?

    struct ContainerInfo: Codable, Sendable {
        let state: String?
        let pid: String?
        let ip: String?
        let cpu: String?
        let memory: String?
    }
}

struct FilesListResponse: Codable, Sendable {
    let path: String
    let entries: [FileEntry]
    let drives: [FileDrive]?
    let writable: Bool?
    let unlockedFor: Int?

    struct FileEntry: Codable, Sendable, Identifiable {
        var id: String { name }
        let name: String
        let type: String // "dir" | "file" | "link"
        let size: Int64?
        let mtime: Double?
        let locked: Bool?
    }

    struct FileDrive: Codable, Sendable, Identifiable {
        var id: String { path }
        let path: String
        let label: String?
        let free: Int64?
        let size: Int64?
    }
}

// MARK: - Notifications (`/api/notifications`)

struct NotificationsResponse: Codable, Sendable {
    let items: [NotificationItem]
    let unreadCount: Int
    let readAt: String?
}

struct NotificationItem: Codable, Sendable, Identifiable {
    var id: String { "\(ts)-\(line.prefix(32))" }
    let ts: String
    let severity: String
    let source: String?
    let line: String
    let unread: Bool
}

// MARK: - Formatting helpers

enum ByteFormat {
    static func rate(_ bytesPerSec: Double) -> String {
        let bits = bytesPerSec * 8
        if bits >= 1_000_000_000 { return String(format: "%.2f Gbps", bits / 1_000_000_000) }
        if bits >= 1_000_000 { return String(format: "%.1f Mbps", bits / 1_000_000) }
        if bits >= 1_000 { return String(format: "%.0f Kbps", bits / 1_000) }
        return "\(Int(bits)) bps"
    }

    static func bytes(_ value: Int64) -> String {
        let b = Double(value)
        if b >= 1_099_511_627_776 { return String(format: "%.2f TB", b / 1_099_511_627_776) }
        if b >= 1_073_741_824 { return String(format: "%.1f GB", b / 1_073_741_824) }
        if b >= 1_048_576 { return String(format: "%.1f MB", b / 1_048_576) }
        if b >= 1_024 { return String(format: "%.0f KB", b / 1_024) }
        return "\(value) B"
    }

    static func compactCount(_ value: Int) -> String {
        if value >= 1_000_000 { return String(format: "%.1fM", Double(value) / 1_000_000) }
        if value >= 1_000 { return String(format: "%.1fk", Double(value) / 1_000) }
        return "\(value)"
    }

    static func uptime(_ seconds: Int) -> String {
        let d = seconds / 86400
        let h = (seconds % 86400) / 3600
        let m = (seconds % 3600) / 60
        if d > 0 { return "\(d)d \(h)h" }
        if h > 0 { return "\(h)h \(m)m" }
        return "\(m)m"
    }
}
