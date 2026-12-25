# D4rknetwork iOS (`mobile/`)

Full-featured native SwiftUI iOS app (iOS 17+, Swift 5.10, zero third-party dependencies) mirroring the D4rknetwork Router Dashboard, powered by **D4rkOrbit v1** — a custom concentric 10-ring optical pairing glyph and real-time camera scanner.

## Quick Start (macOS / Xcode)

1. Install [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`).
2. Generate and open the Xcode project:
   ```bash
   cd dashapp/mobile
   xcodegen generate
   open D4rknetwork.xcodeproj
   ```
3. Pick your Apple Development Team under **Signing & Capabilities** and run on your iPhone (iOS 17+).

## App Modules

- **Pairing (`PairingFlowView`, `D4rkOrbitScannerView`)**: Live AVFoundation camera scanner for the D4rkOrbit v1 glyph + manual `D4RK-XXXX-XXXX` fallback, Keychain storage, and automatic `Bearer` token refresh.
- **Overview (`OverviewView`)**: Swipeable 3-slide hero telemetry carousel inspired by the mobile web dashboard (**Throughput RX/TX**, **Avg Latency + Cloudflare/Google/Quad9 ping pills**, **DNS Activity**), live auto-polling (`Live`, `1h`, `6h`, `24h`, `1w`, `1m`), ISP card, CPU/RAM/Temp tiles, physical port strip, and Wi-Fi radios.
- **Clients (`ClientsView`)**: Enriched LAN + Wi-Fi clients (`All` / `Wi-Fi` / `Wired` filter + search), signal dBm & link rate sheet, IP/MAC copy, and one-tap **Kick** / **60s Temp Ban**.
- **Network (`NetworkHubView`, `TopologyCanvasView`)**: Interfaces (Up/Down/Renew DHCP + routing table), Wi-Fi radio controls + **RF Spectrum Scan** chart, Firewall & Port Forwards (toggle/create/delete), and native Canvas **Topology** map.
- **Shield (`ShieldView`, `VPNView`, `DNSView`)**: VPN tunnel status, profiles connect/disconnect, `pbr` policy routing management, **AdGuard Home** stats + protection toggle, and **Pi-hole** stats + blocking toggle + recent queries.
- **More / System (`MoreHubView`)**:
  - **Activity & Insights** (`ActivityView`): Traffic flow risk summary, destination countries, top apps, live flows, and searchable/filterable Syslog.
  - **Diagnostics** (`DiagnosticsView`): Router WAN Speedtest + `ping`, `traceroute`, `nslookup` terminal.
  - **Storage** (`StorageView`): Mounted filesystems, block devices, and USB devices.
  - **Containers** (`ContainersView`): LXC container list, CPU/RAM/PID/IP inspection, and live log tail.
  - **Router Files** (`FilesBrowserView`): Drive switcher, directory browsing, text viewer, and password-gated unlock for protected files.
  - **Security & Controls**: Alerts inbox, Face ID / Passcode lock, password-confirmed Router Reboot, and Unpair.

## D4rkOrbit v1 Optical Specification

Shared bit-for-bit between [`lib/d4rk-orbit.ts`](../lib/d4rk-orbit.ts) (server SVG generator) and [`D4rkOrbitCodec.swift`](./D4rknetwork/Core/D4rkOrbitCodec.swift) (iOS optical decoder):

- **Geometry**: 10 staggered concentric orbital rings (`r = 0.22..0.805`, sectors `[24, 30, 36, 42, 48, 54, 60, 66, 72, 78]` = **510 bits**), framed by 4 circular corner bullseye anchors at `(±0.84, ±0.84)`, 2 asymmetric NW diamond compass pips for 0° rotation lock, and a central hexagonal aperture for live black/white luminance calibration.
- **Packet**: `63 bytes` (`504 bits`) + `6 sync bits (101010)`:
  - Byte `0`: Magic `0xD4`
  - Byte `1`: Version `0x1` (high nibble) + flags (`isHTTPS`, `hasCustomPort`, `hostType`: IPv4 or UTF-8 hostname)
  - Bytes `2..9`: 64-bit single-use pairing secret
  - Bytes `10..58`: Compact IPv4 or length-prefixed hostname + optional uint16 big-endian port
  - Bytes `59..62`: IEEE 802.3 CRC-32 (big-endian)
  - Whitened via deterministic `xorshift32(0xD42C02B1)` mask.
