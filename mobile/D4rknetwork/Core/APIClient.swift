import Foundation
import UIKit

enum APIError: LocalizedError {
    case invalidURL
    case unauthorized
    case serverError(Int, String)
    case decodingError(String)
    case notPaired

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return "Invalid dashboard server URL."
        case .unauthorized:
            return "Session expired or device revoked. Pair your iPhone again."
        case .serverError(let code, let message):
            return message.isEmpty ? "Server returned HTTP \(code)." : message
        case .decodingError(let detail):
            return "Unexpected response format: \(detail)"
        case .notPaired:
            return "No dashboard paired yet."
        }
    }
}

/// Thread-safe network client for `dashapp` with automatic Bearer token refresh.
actor APIClient {
    private var credentials: PairedCredentials?
    private let session: URLSession
    private let decoder = JSONDecoder()

    init(credentials: PairedCredentials? = nil) {
        self.credentials = credentials
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 20
        cfg.timeoutIntervalForResource = 60
        cfg.waitsForConnectivity = false
        self.session = URLSession(configuration: cfg)
    }

    func updateCredentials(_ credentials: PairedCredentials?) {
        self.credentials = credentials
    }

    func currentCredentials() -> PairedCredentials? {
        credentials
    }

    // MARK: - Pairing (Unauthenticated)

    func claimPairing(
        serverURL: String,
        glyphSecret: String? = nil,
        code: String? = nil
    ) async throws -> PairedCredentials {
        var base = serverURL
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if !base.isEmpty && !base.contains("://") {
            base = "http://\(base)"
        }
        guard let url = URL(string: "\(base)/api/mobile/pair/claim") else {
            throw APIError.invalidURL
        }

        let deviceName = await MainActor.run { UIDevice.current.name }
        let deviceModel = await MainActor.run { UIDevice.current.model }
        let osVersion = await MainActor.run { "\(UIDevice.current.systemName) \(UIDevice.current.systemVersion)" }

        var payload: [String: String] = [
            "deviceName": deviceName,
            "deviceModel": deviceModel,
            "osVersion": osVersion,
        ]
        if let glyphSecret, !glyphSecret.isEmpty { payload["glyphSecret"] = glyphSecret }
        if let code, !code.isEmpty { payload["code"] = code }

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(payload)

        let (data, resp) = try await session.data(for: req)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(status) else {
            throw APIError.serverError(status, extractErrorMessage(from: data))
        }

        let claimed = try decoder.decode(PairClaimResponse.self, from: data)
        let creds = PairedCredentials(
            serverURL: base,
            serverName: claimed.serverName,
            deviceId: claimed.deviceId,
            username: claimed.username,
            accessToken: claimed.accessToken,
            accessTokenExpiresAt: claimed.accessTokenExpiresAt,
            refreshToken: claimed.refreshToken
        )
        self.credentials = creds
        return creds
    }

    // MARK: - Bootstrap & Overview

    func bootstrap() async throws -> BootstrapResponse {
        try await request("GET", path: "/api/mobile/bootstrap")
    }

    func overview() async throws -> OverviewResponse {
        try await request("GET", path: "/api/overview")
    }

    func bandwidth(device: String = "br-lan", range: BandwidthRange = .live, latencyMs: Double? = nil) async throws -> BandwidthResponse {
        var q = "device=\(device)&range=\(range.rawValue)"
        if let latencyMs { q += "&latency=\(String(format: "%.1f", latencyMs))" }
        return try await request("GET", path: "/api/router/bandwidth?\(q)")
    }

    func pingTargets() async throws -> PingResponse {
        try await request("GET", path: "/api/router/ping")
    }

    func ispInfo() async throws -> ISPInfo {
        try await request("GET", path: "/api/router/isp")
    }

    // MARK: - Clients, Network & Firewall

    func clients() async throws -> ClientsResponse {
        try await request("GET", path: "/api/router/clients")
    }

    func networkDump() async throws -> NetworkDumpResponse {
        try await request("GET", path: "/api/router/network")
    }

    func firewallConfig() async throws -> (forwards: [PortForwardRule], rules: [FirewallRuleItem]) {
        let data = try await routerActionRaw(action: "uci_get", params: ["config": "firewall"])
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let result = obj["result"] as? [String: Any],
              let values = result["values"] as? [String: [String: Any]] else {
            return ([], [])
        }

        var forwards: [PortForwardRule] = []
        var rules: [FirewallRuleItem] = []

        for (sectionId, sec) in values {
            let type = sec[".type"] as? String ?? ""
            let enabled = (sec["enabled"] as? String) != "0"
            if type == "redirect" {
                let protoRaw = sec["proto"]
                let protoStr: String
                if let s = protoRaw as? String { protoStr = s }
                else if let arr = protoRaw as? [String] { protoStr = arr.joined(separator: "/") }
                else { protoStr = "tcp/udp" }

                forwards.append(PortForwardRule(
                    id: sectionId,
                    name: (sec["name"] as? String) ?? sectionId,
                    proto: protoStr,
                    srcDport: (sec["src_dport"] as? String) ?? "",
                    destIP: (sec["dest_ip"] as? String) ?? "",
                    destPort: (sec["dest_port"] as? String) ?? "",
                    enabled: enabled
                ))
            } else if type == "rule" {
                let protoRaw = sec["proto"]
                let protoStr: String
                if let s = protoRaw as? String { protoStr = s }
                else if let arr = protoRaw as? [String] { protoStr = arr.joined(separator: "/") }
                else { protoStr = "any" }

                rules.append(FirewallRuleItem(
                    id: sectionId,
                    name: (sec["name"] as? String) ?? sectionId,
                    src: (sec["src"] as? String) ?? "*",
                    dest: (sec["dest"] as? String) ?? "*",
                    target: (sec["target"] as? String) ?? "ACCEPT",
                    proto: protoStr,
                    enabled: enabled
                ))
            }
        }

        forwards.sort { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        rules.sort { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        return (forwards, rules)
    }

    func routerAction(action: String, params: [String: Any] = [:], dashboardPassword: String? = nil) async throws {
        _ = try await routerActionRaw(action: action, params: params, dashboardPassword: dashboardPassword)
    }

    private func routerActionRaw(action: String, params: [String: Any] = [:], dashboardPassword: String? = nil) async throws -> Data {
        var bodyObj: [String: Any] = ["action": action, "params": params]
        if let pw = dashboardPassword {
            var p = params
            p["dashboardPassword"] = pw
            bodyObj["params"] = p
        }
        let bodyData = try JSONSerialization.data(withJSONObject: bodyObj)
        var extraHeaders: [String: String] = [:]
        if let pw = dashboardPassword {
            extraHeaders["x-dashboard-password"] = pw
        }
        return try await rawRequest("POST", path: "/api/router/action", body: bodyData, extraHeaders: extraHeaders)
    }

    // MARK: - DNS (AdGuard & Pi-hole)

    func adguardStats() async throws -> AdGuardStatsResponse {
        try await request("GET", path: "/api/adguard/stats")
    }

    func toggleAdguardProtection(enabled: Bool) async throws {
        struct Body: Encodable { let action: String; let enabled: Bool }
        let _: EmptyOK = try await request("POST", path: "/api/adguard/action", body: Body(action: "protection", enabled: enabled))
    }

    func piholeStats() async throws -> PiholeResponse {
        try await request("GET", path: "/api/pihole")
    }

    func setPiholeBlocking(enabled: Bool) async throws {
        struct Body: Encodable { let action: String; let enabled: Bool }
        let _: EmptyOK = try await request("POST", path: "/api/pihole", body: Body(action: "set_blocking", enabled: enabled))
    }

    // MARK: - VPN

    func vpnStatus() async throws -> VPNStatusResponse {
        try await request("GET", path: "/api/vpn/status")
    }

    func vpnProfiles() async throws -> [VPNProfile] {
        let data = try await rawRequest("GET", path: "/api/vpn/profiles", body: nil)
        if let wrapped = try? decoder.decode(VPNProfilesResponse.self, from: data), let list = wrapped.profiles {
            return list
        }
        if let list = try? decoder.decode([VPNProfile].self, from: data) {
            return list
        }
        return []
    }

    func vpnPolicies() async throws -> [VPNPolicy] {
        let data = try await rawRequest("GET", path: "/api/vpn/policies", body: nil)
        if let wrapped = try? decoder.decode(VPNPoliciesResponse.self, from: data), let list = wrapped.policies {
            return list
        }
        if let list = try? decoder.decode([VPNPolicy].self, from: data) {
            return list
        }
        return []
    }

    func vpnConnect(profileId: String) async throws {
        struct Body: Encodable { let profile_id: String }
        let _: EmptyOK = try await request("POST", path: "/api/vpn/connect", body: Body(profile_id: profileId))
    }

    func vpnDisconnect() async throws {
        let _: EmptyOK = try await request("POST", path: "/api/vpn/disconnect")
    }

    func vpnDeletePolicy(id: String) async throws {
        _ = try await rawRequest("DELETE", path: "/api/vpn/policies/\(id)", body: nil)
    }

    // MARK: - Activity (Insights & Syslog)

    func insights() async throws -> InsightsResponse {
        try await request("GET", path: "/api/router/insights")
    }

    func syslog(filter: String = "all", query: String = "", limit: Int = 200) async throws -> SyslogResponse {
        var comps = URLComponents()
        comps.queryItems = [
            URLQueryItem(name: "filter", value: filter),
            URLQueryItem(name: "q", value: query),
            URLQueryItem(name: "limit", value: String(limit)),
        ]
        let qs = comps.percentEncodedQuery ?? ""
        return try await request("GET", path: "/api/router/syslog?\(qs)")
    }

    func clearSyslog() async throws {
        _ = try await rawRequest("DELETE", path: "/api/router/syslog", body: nil)
    }

    // MARK: - Diagnostics, Speedtest & RF Scan

    func runDiagnostic(tool: String, target: String) async throws -> DiagnosticResult {
        struct Body: Encodable { let tool: String; let target: String }
        return try await request("POST", path: "/api/diagnostics", body: Body(tool: tool, target: target))
    }

    func runSpeedtest() async throws -> SpeedtestResult {
        try await request("POST", path: "/api/diagnostics/speedtest")
    }

    func runRFScan() async throws -> RFScanResponse {
        try await request("GET", path: "/api/diagnostics/rf-scan")
    }

    // MARK: - Storage, Containers & Files

    func storage() async throws -> StorageResponse {
        try await request("GET", path: "/api/router/storage")
    }

    func containerList() async throws -> [ContainerItem] {
        let data = try await routerActionRaw(action: "container_list")
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let map = obj["result"] as? [String: String] else {
            return []
        }
        return map.map { ContainerItem(name: $0.key, state: $0.value) }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    func containerLogs(name: String, tail: Int = 100) async throws -> ContainerLogsResponse {
        let encoded = name.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? name
        return try await request("GET", path: "/api/router/containers/logs?name=\(encoded)&tail=\(tail)")
    }

    func listFiles(path: String) async throws -> FilesListResponse {
        let encoded = path.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "/"
        return try await request("GET", path: "/api/files?op=list&path=\(encoded)")
    }

    func readTextFile(path: String) async throws -> String {
        struct ReadResp: Decodable { let content: String }
        let encoded = path.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "/"
        let res: ReadResp = try await request("GET", path: "/api/files?op=read&path=\(encoded)")
        return res.content
    }

    func fileOperation(op: String, path: String? = nil, content: String? = nil, password: String? = nil) async throws {
        var obj: [String: Any] = ["op": op]
        if let path { obj["path"] = path }
        if let content { obj["content"] = content }
        if let password { obj["password"] = password }
        let data = try JSONSerialization.data(withJSONObject: obj)
        _ = try await rawRequest("POST", path: "/api/files", body: data)
    }

    // MARK: - Notifications

    func notifications() async throws -> NotificationsResponse {
        try await request("GET", path: "/api/notifications")
    }

    func markNotificationsRead() async throws {
        struct Body: Encodable { let action: String }
        let _: EmptyOK = try await request("POST", path: "/api/notifications", body: Body(action: "mark_read"))
    }

    // MARK: - Settings & Paired Devices

    func updateDashboardName(_ name: String) async throws {
        struct Body: Encodable { let name: String }
        let _: EmptyOK = try await request("POST", path: "/api/settings", body: Body(name: name))
    }

    func mobileDevices() async throws -> [PairedDeviceInfo] {
        struct DevicesResp: Decodable { let devices: [PairedDeviceInfo] }
        let res: DevicesResp = try await request("GET", path: "/api/mobile/devices")
        return res.devices
    }

    func revokeMobileDevice(id: String) async throws {
        let encoded = id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? id
        _ = try await rawRequest("DELETE", path: "/api/mobile/devices?id=\(encoded)", body: nil)
    }

    // MARK: - Core Transport + Auto Refresh

    private struct EmptyOK: Decodable {
        let ok: Bool?
    }

    private func request<T: Decodable>(_ method: String, path: String) async throws -> T {
        let data = try await rawRequest(method, path: path, body: nil)
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw APIError.decodingError(error.localizedDescription)
        }
    }

    private func request<T: Decodable, B: Encodable>(_ method: String, path: String, body: B) async throws -> T {
        let bodyData = try JSONEncoder().encode(body)
        let data = try await rawRequest(method, path: path, body: bodyData)
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw APIError.decodingError(error.localizedDescription)
        }
    }

    private func rawRequest(
        _ method: String,
        path: String,
        body: Data?,
        extraHeaders: [String: String] = [:],
        allowRetry: Bool = true
    ) async throws -> Data {
        guard let creds = credentials else { throw APIError.notPaired }
        guard let url = URL(string: "\(creds.serverURL)\(path)") else { throw APIError.invalidURL }

        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("Bearer \(creds.accessToken)", forHTTPHeaderField: "Authorization")
        for (k, v) in extraHeaders {
            req.setValue(v, forHTTPHeaderField: k)
        }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = body
        }

        let (data, resp) = try await session.data(for: req)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0

        if status == 401 && allowRetry {
            try await refreshAccessToken()
            return try await rawRequest(method, path: path, body: body, extraHeaders: extraHeaders, allowRetry: false)
        }

        if status == 401 {
            throw APIError.unauthorized
        }

        guard (200...299).contains(status) else {
            throw APIError.serverError(status, extractErrorMessage(from: data))
        }
        return data
    }

    private func refreshAccessToken() async throws {
        guard var creds = credentials else { throw APIError.notPaired }
        guard let url = URL(string: "\(creds.serverURL)/api/mobile/refresh") else { throw APIError.invalidURL }

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode([
            "deviceId": creds.deviceId,
            "refreshToken": creds.refreshToken,
        ])

        let (data, resp) = try await session.data(for: req)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(status) else {
            throw APIError.unauthorized
        }

        let refreshed = try decoder.decode(TokenRefreshResponse.self, from: data)
        creds.accessToken = refreshed.accessToken
        creds.accessTokenExpiresAt = refreshed.accessTokenExpiresAt
        self.credentials = creds
        try? KeychainStore.save(creds)
    }

    private func extractErrorMessage(from data: Data) -> String {
        if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let err = json["error"] as? String {
            return err
        }
        return ""
    }
}
