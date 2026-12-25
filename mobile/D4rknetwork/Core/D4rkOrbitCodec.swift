import CoreGraphics
import CoreVideo
import Foundation
import simd

/// Decoded payload from a D4rkOrbit v1 optical pairing glyph.
struct D4rkOrbitPayload: Equatable, Sendable {
    let serverURL: String
    /// 16 lowercase hex chars (8 bytes = 64 bits).
    let glyphSecret: String
}

/// Bit-exact Swift implementation of the D4rkOrbit v1 optical code specification
/// (`dashapp/lib/d4rk-orbit.ts`), including both packet encode/decode and live
/// camera-frame optical recognition via 4-point perspective homography.
enum D4rkOrbitCodec {
    static let magic: UInt8 = 0xD4
    static let version: UInt8 = 1
    static let payloadByteCount = 63
    static let totalBitCount = 510
    static let syncBits: [UInt8] = [1, 0, 1, 0, 1, 0]
    static let whitenSeed: UInt32 = 0xD42C02B1

    static let ringRadii: [Float] = [
        0.22, 0.285, 0.35, 0.415, 0.48, 0.545, 0.61, 0.675, 0.74, 0.805,
    ]
    static let ringSectors: [Int] = [
        24, 30, 36, 42, 48, 54, 60, 66, 72, 78,
    ]
    static let anchorCoord: Float = 0.84
    static let nwPips: [SIMD2<Float>] = [
        SIMD2<Float>(-0.66, -0.84),
        SIMD2<Float>(-0.84, -0.66),
    ]

    // MARK: - CRC-32 (IEEE 802.3)

    private static let crc32Table: [UInt32] = {
        (0..<256).map { i -> UInt32 in
            var c = UInt32(i)
            for _ in 0..<8 {
                c = (c & 1) != 0 ? (0xEDB88320 ^ (c >> 1)) : (c >> 1)
            }
            return c
        }
    }()

    static func crc32(_ bytes: ArraySlice<UInt8>) -> UInt32 {
        var crc: UInt32 = 0xFFFFFFFF
        for b in bytes {
            let idx = Int((crc ^ UInt32(b)) & 0xFF)
            crc = crc32Table[idx] ^ (crc >> 8)
        }
        return crc ^ 0xFFFFFFFF
    }

    // MARK: - Deterministic xorshift32 Whitening

    static func applyWhitening(_ bytes: [UInt8]) -> [UInt8] {
        var out = [UInt8](repeating: 0, count: bytes.count)
        var state = whitenSeed
        for i in 0..<bytes.count {
            state ^= state &<< 13
            state ^= state &>> 17
            state ^= state &<< 5
            out[i] = bytes[i] ^ UInt8(state & 0xFF)
        }
        return out
    }

    // MARK: - Packet Encode / Decode

    static func encodeBits(payload: D4rkOrbitPayload) -> [UInt8]? {
        guard let url = URL(string: payload.serverURL.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = url.host?.lowercased(), !host.isEmpty else {
            return nil
        }

        let isHTTPS = scheme == "https"
        let defaultPort = isHTTPS ? 443 : 80
        let port = url.port ?? defaultPort
        guard port >= 1 && port <= 65535 else { return nil }
        let hasCustomPort = port != defaultPort

        let secretHex = payload.glyphSecret.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard secretHex.count == 16, let secretBytes = hexToBytes(secretHex) else { return nil }

        let ipv4 = parseIPv4(host)
        let hostType: UInt8 = ipv4 != nil ? 0 : 1
        let hostBytes = ipv4 ?? Array(host.utf8)
        let maxHostLen = hasCustomPort ? 46 : 48
        if ipv4 == nil && (hostBytes.isEmpty || hostBytes.count > maxHostLen) { return nil }

        var packet = [UInt8](repeating: 0, count: payloadByteCount)
        packet[0] = magic
        let flags: UInt8 = (isHTTPS ? 0x01 : 0x00) | (hasCustomPort ? 0x02 : 0x00) | ((hostType & 0x03) << 2)
        packet[1] = ((version & 0x0F) << 4) | (flags & 0x0F)

        for i in 0..<8 { packet[2 + i] = secretBytes[i] }

        var offset = 10
        if ipv4 != nil {
            for b in hostBytes { packet[offset] = b; offset += 1 }
        } else {
            packet[offset] = UInt8(hostBytes.count); offset += 1
            for b in hostBytes { packet[offset] = b; offset += 1 }
        }

        if hasCustomPort {
            packet[offset] = UInt8((port >> 8) & 0xFF); offset += 1
            packet[offset] = UInt8(port & 0xFF); offset += 1
        }

        let checksum = crc32(packet[0..<59])
        packet[59] = UInt8((checksum >> 24) & 0xFF)
        packet[60] = UInt8((checksum >> 16) & 0xFF)
        packet[61] = UInt8((checksum >> 8) & 0xFF)
        packet[62] = UInt8(checksum & 0xFF)

        let whitened = applyWhitening(packet)
        var bits = [UInt8]()
        bits.reserveCapacity(totalBitCount)
        for b in whitened {
            for k in (0..<8).reversed() {
                bits.append((b >> k) & 1)
            }
        }
        bits.append(contentsOf: syncBits)
        return bits
    }

    static func decodeBits(_ bits: [UInt8]) -> D4rkOrbitPayload? {
        guard bits.count == totalBitCount else { return nil }

        for i in 0..<syncBits.count {
            if bits[504 + i] != syncBits[i] { return nil }
        }

        var whitened = [UInt8](repeating: 0, count: payloadByteCount)
        for b in 0..<payloadByteCount {
            var val: UInt8 = 0
            for k in 0..<8 {
                val = (val << 1) | (bits[b * 8 + k] & 1)
            }
            whitened[b] = val
        }

        let packet = applyWhitening(whitened)
        guard packet[0] == magic else { return nil }
        guard ((packet[1] >> 4) & 0x0F) == version else { return nil }

        let expectedCrc =
            (UInt32(packet[59]) << 24) |
            (UInt32(packet[60]) << 16) |
            (UInt32(packet[61]) << 8) |
            UInt32(packet[62])
        let actualCrc = crc32(packet[0..<59])
        guard expectedCrc == actualCrc else { return nil }

        let flags = packet[1] & 0x0F
        let isHTTPS = (flags & 0x01) != 0
        let hasCustomPort = (flags & 0x02) != 0
        let hostType = (flags >> 2) & 0x03

        let glyphSecret = packet[2..<10].map { String(format: "%02x", $0) }.joined()

        var offset = 10
        let host: String
        if hostType == 0 {
            host = "\(packet[offset]).\(packet[offset + 1]).\(packet[offset + 2]).\(packet[offset + 3])"
            offset += 4
        } else if hostType == 1 {
            let len = Int(packet[offset])
            offset += 1
            guard len >= 1, offset + len + (hasCustomPort ? 2 : 0) <= 59 else { return nil }
            guard let decoded = String(bytes: packet[offset..<(offset + len)], encoding: .utf8) else { return nil }
            host = decoded
            offset += len
        } else {
            return nil
        }

        var portSuffix = ""
        if hasCustomPort {
            let port = (Int(packet[offset]) << 8) | Int(packet[offset + 1])
            guard port >= 1 && port <= 65535 else { return nil }
            portSuffix = ":\(port)"
        }

        let scheme = isHTTPS ? "https" : "http"
        return D4rkOrbitPayload(serverURL: "\(scheme)://\(host)\(portSuffix)", glyphSecret: glyphSecret)
    }

    // MARK: - Optical Camera Decoder

    struct OpticalScanResult {
        let payload: D4rkOrbitPayload?
        /// Detected corner anchor centers in normalized image coordinates [0, 1] x [0, 1].
        let detectedAnchors: [SIMD2<Float>]
    }

    /// Decode a D4rkOrbit v1 glyph directly from an AVFoundation camera pixel buffer (Y-plane).
    static func scanPixelBuffer(_ pixelBuffer: CVPixelBuffer) -> OpticalScanResult {
        CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }

        let width = CVPixelBufferGetWidthOfPlane(pixelBuffer, 0)
        let height = CVPixelBufferGetHeightOfPlane(pixelBuffer, 0)
        let bytesPerRow = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 0)
        guard width > 64, height > 64,
              let base = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 0) else {
            return OpticalScanResult(payload: nil, detectedAnchors: [])
        }

        let ptr = base.assumingMemoryBound(to: UInt8.self)
        // Downsample to ~480px on the shorter side for responsive 30fps scanning
        let targetShort = 480
        let strideStep = max(1, min(width, height) / targetShort)
        let w = width / strideStep
        let h = height / strideStep
        var gray = [UInt8](repeating: 0, count: w * h)
        for y in 0..<h {
            let srcRow = (y * strideStep) * bytesPerRow
            let dstRow = y * w
            for x in 0..<w {
                gray[dstRow + x] = ptr[srcRow + x * strideStep]
            }
        }

        return scanLumaBuffer(gray, width: w, height: h)
    }

    /// Decode a D4rkOrbit v1 glyph from an 8-bit grayscale buffer (also used by unit tests).
    static func scanLumaBuffer(_ gray: [UInt8], width w: Int, height h: Int) -> OpticalScanResult {
        guard w >= 64, h >= 64, gray.count == w * h else {
            return OpticalScanResult(payload: nil, detectedAnchors: [])
        }

        // 1. Integral image for fast adaptive local thresholding
        var integral = [Int](repeating: 0, count: (w + 1) * (h + 1))
        for y in 0..<h {
            var rowSum = 0
            let srcRow = y * w
            let prevRow = y * (w + 1)
            let curRow = (y + 1) * (w + 1)
            for x in 0..<w {
                rowSum += Int(gray[srcRow + x])
                integral[curRow + x + 1] = integral[prevRow + x + 1] + rowSum
            }
        }

        let blockR = max(12, min(w, h) / 14)
        var binary = [UInt8](repeating: 0, count: w * h) // 1 = dark, 0 = light
        for y in 0..<h {
            let y0 = max(0, y - blockR)
            let y1 = min(h, y + blockR + 1)
            let row0 = y0 * (w + 1)
            let row1 = y1 * (w + 1)
            for x in 0..<w {
                let x0 = max(0, x - blockR)
                let x1 = min(w, x + blockR + 1)
                let area = (x1 - x0) * (y1 - y0)
                let sum = integral[row1 + x1] - integral[row0 + x1] - integral[row1 + x0] + integral[row0 + x0]
                let threshold = (sum * 82) / (area * 100)
                binary[y * w + x] = Int(gray[y * w + x]) < threshold ? 1 : 0
            }
        }

        // 2. Find circular bullseye anchor candidates (symmetric dark-light-dark-light-dark profile)
        let candidates = findBullseyeAnchors(binary: binary, width: w, height: h)
        let normAnchors = candidates.map { SIMD2<Float>($0.x / Float(w), $0.y / Float(h)) }

        guard candidates.count >= 4 else {
            return OpticalScanResult(payload: nil, detectedAnchors: normAnchors)
        }

        // 3. Pick best quad of 4 anchors & attempt perspective-rectified decode
        let quads = candidateQuads(from: candidates)
        for quad in quads {
            if let payload = decodeQuad(quad, gray: gray, width: w, height: h) {
                let locked = quad.map { SIMD2<Float>($0.x / Float(w), $0.y / Float(h)) }
                return OpticalScanResult(payload: payload, detectedAnchors: locked)
            }
        }

        return OpticalScanResult(payload: nil, detectedAnchors: normAnchors)
    }

    // MARK: - Bullseye Detection

    private struct AnchorCandidate {
        var x: Float
        var y: Float
        var size: Float
        var votes: Int
    }

    private static func matchesBullseyeProfile(_ runs: (Int, Int, Int, Int, Int)) -> Bool {
        let (r0, r1, r2, r3, r4) = runs
        let total = r0 + r1 + r2 + r3 + r4
        guard total >= 12 else { return false }
        let ringAvg = Float(r0 + r4) * 0.5
        let gapAvg = Float(r1 + r3) * 0.5
        guard ringAvg >= 1.5, gapAvg >= 1.5 else { return false }

        // Symmetry check on outer stroke and light moat
        let ringSym = abs(Float(r0 - r4)) / max(ringAvg, 1)
        let gapSym = abs(Float(r1 - r3)) / max(gapAvg, 1)
        guard ringSym < 0.75, gapSym < 0.75 else { return false }

        // Expected proportions ~ 1 : 1.64 : 3.0 : 1.64 : 1 (generous tolerance for camera blur)
        let centerRatio = Float(r2) / ringAvg
        let gapRatio = gapAvg / ringAvg
        return centerRatio >= 1.35 && centerRatio <= 5.2 && gapRatio >= 0.6 && gapRatio <= 3.6
    }

    private static func verifyVerticalBullseye(binary: [UInt8], width w: Int, height h: Int, cx: Int, cy: Int, expectedSize: Float) -> (Float, Float)? {
        guard cx >= 0, cx < w, cy >= 0, cy < h, binary[cy * w + cx] == 1 else { return nil }

        // Walk upward and downward from center dark dot to measure the 5 segments
        var yTop = cy
        while yTop > 0 && binary[(yTop - 1) * w + cx] == 1 { yTop -= 1 }
        var yBot = cy
        while yBot + 1 < h && binary[(yBot + 1) * w + cx] == 1 { yBot += 1 }
        let r2 = yBot - yTop + 1

        var uGapTop = yTop - 1
        while uGapTop >= 0 && binary[uGapTop * w + cx] == 0 { uGapTop -= 1 }
        let r1 = yTop - 1 - uGapTop
        guard uGapTop >= 0 else { return nil }
        var uRingTop = uGapTop
        while uRingTop > 0 && binary[(uRingTop - 1) * w + cx] == 1 { uRingTop -= 1 }
        let r0 = uGapTop - uRingTop + 1

        var dGapBot = yBot + 1
        while dGapBot < h && binary[dGapBot * w + cx] == 0 { dGapBot += 1 }
        let r3 = dGapBot - (yBot + 1)
        guard dGapBot < h else { return nil }
        var dRingBot = dGapBot
        while dRingBot + 1 < h && binary[(dRingBot + 1) * w + cx] == 1 { dRingBot += 1 }
        let r4 = dRingBot - dGapBot + 1

        let total = Float(r0 + r1 + r2 + r3 + r4)
        guard abs(total - expectedSize) / max(expectedSize, 1) < 0.45 else { return nil }
        guard matchesBullseyeProfile((r0, r1, r2, r3, r4)) else { return nil }

        let refinedY = Float(yTop + yBot) * 0.5
        return (refinedY, total)
    }

    private static func findBullseyeAnchors(binary: [UInt8], width w: Int, height h: Int) -> [AnchorCandidate] {
        var clusters: [AnchorCandidate] = []
        let rowStep = max(1, h / 240)

        for y in stride(from: 2, to: h - 2, by: rowStep) {
            let rowOff = y * w
            var x = 0
            // Collect run-lengths of alternating dark(1)/light(0) segments
            var runs: [(val: UInt8, start: Int, len: Int)] = []
            while x < w {
                let v = binary[rowOff + x]
                let start = x
                while x < w && binary[rowOff + x] == v { x += 1 }
                runs.append((v, start, x - start))
            }
            guard runs.count >= 5 else { continue }

            for i in 0...(runs.count - 5) {
                guard runs[i].val == 1,
                      runs[i + 1].val == 0,
                      runs[i + 2].val == 1,
                      runs[i + 3].val == 0,
                      runs[i + 4].val == 1 else { continue }

                let tuple = (runs[i].len, runs[i + 1].len, runs[i + 2].len, runs[i + 3].len, runs[i + 4].len)
                guard matchesBullseyeProfile(tuple) else { continue }

                let totalW = Float(tuple.0 + tuple.1 + tuple.2 + tuple.3 + tuple.4)
                let cxFloat = Float(runs[i + 2].start) + Float(runs[i + 2].len) * 0.5
                let cx = Int(cxFloat.rounded())

                guard let (cyFloat, totalH) = verifyVerticalBullseye(
                    binary: binary, width: w, height: h, cx: cx, cy: y, expectedSize: totalW
                ) else { continue }

                let avgSize = (totalW + totalH) * 0.5
                // Merge into existing cluster if close
                var merged = false
                for idx in 0..<clusters.count {
                    let dx = clusters[idx].x - cxFloat
                    let dy = clusters[idx].y - cyFloat
                    let dist = sqrt(dx * dx + dy * dy)
                    if dist < max(avgSize * 0.5, 8) {
                        let v = Float(clusters[idx].votes)
                        clusters[idx].x = (clusters[idx].x * v + cxFloat) / (v + 1)
                        clusters[idx].y = (clusters[idx].y * v + cyFloat) / (v + 1)
                        clusters[idx].size = (clusters[idx].size * v + avgSize) / (v + 1)
                        clusters[idx].votes += 1
                        merged = true
                        break
                    }
                }
                if !merged {
                    clusters.append(AnchorCandidate(x: cxFloat, y: cyFloat, size: avgSize, votes: 1))
                }
            }
        }

        return clusters
            .filter { $0.votes >= 2 }
            .sorted { $0.votes > $1.votes }
            .prefix(10)
            .map { $0 }
    }

    private static func candidateQuads(from anchors: [AnchorCandidate]) -> [[SIMD2<Float>]] {
        let count = anchors.count
        guard count >= 4 else { return [] }
        var scored: [(score: Float, quad: [SIMD2<Float>])] = []

        let limit = min(count, 8)
        for a in 0..<limit {
            for b in (a + 1)..<limit {
                for c in (b + 1)..<limit {
                    for d in (c + 1)..<limit {
                        let group = [anchors[a], anchors[b], anchors[c], anchors[d]]
                        let sizes = group.map(\.size)
                        let meanSize = sizes.reduce(0, +) / 4
                        let sizeSpread = sizes.map { abs($0 - meanSize) / max(meanSize, 1) }.max() ?? 1
                        guard sizeSpread < 0.45 else { continue }

                        let pts = orderClockwise(group.map { SIMD2<Float>($0.x, $0.y) })
                        guard isConvexQuad(pts) else { continue }

                        let e0 = simd_distance(pts[0], pts[1])
                        let e1 = simd_distance(pts[1], pts[2])
                        let e2 = simd_distance(pts[2], pts[3])
                        let e3 = simd_distance(pts[3], pts[0])
                        let minE = min(min(e0, e1), min(e2, e3))
                        let maxE = max(max(e0, e1), max(e2, e3))
                        guard minE > meanSize * 3.0, maxE / max(minE, 1) < 1.85 else { continue }

                        let votesSum = Float(group.reduce(0) { $0 + $1.votes })
                        let squareness = minE / max(maxE, 1)
                        scored.append((votesSum * squareness, pts))
                    }
                }
            }
        }

        return scored.sorted { $0.score > $1.score }.prefix(6).map(\.quad)
    }

    private static func orderClockwise(_ pts: [SIMD2<Float>]) -> [SIMD2<Float>] {
        let center = pts.reduce(SIMD2<Float>(0, 0), +) / Float(pts.count)
        return pts.sorted {
            atan2($0.y - center.y, $0.x - center.x) < atan2($1.y - center.y, $1.x - center.x)
        }
    }

    private static func isConvexQuad(_ p: [SIMD2<Float>]) -> Bool {
        guard p.count == 4 else { return false }
        var sign: Float = 0
        for i in 0..<4 {
            let a = p[i]
            let b = p[(i + 1) % 4]
            let c = p[(i + 2) % 4]
            let cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
            if abs(cross) < 1 { return false }
            if sign == 0 { sign = cross }
            else if sign * cross < 0 { return false }
        }
        return true
    }

    // MARK: - Perspective Homography & Polar Sampling

    private static func decodeQuad(_ quad: [SIMD2<Float>], gray: [UInt8], width w: Int, height h: Int) -> D4rkOrbitPayload? {
        let a = anchorCoord
        let src: [SIMD2<Float>] = [
            SIMD2<Float>(-a, -a), // NW
            SIMD2<Float>(a, -a),  // NE
            SIMD2<Float>(a, a),   // SE
            SIMD2<Float>(-a, a),  // SW
        ]

        // Test each of the 4 cyclic rotations, prioritizing the one where NW pips are darkest
        var rotations: [(score: Float, H: simd_float3x3)] = []
        for rot in 0..<4 {
            let dst = (0..<4).map { quad[(rot + $0) % 4] }
            guard let H = computeHomography(src: src, dst: dst) else { continue }

            // Measure contrast between NW pips (should be dark) and symmetric NE/SE/SW clear zones (should be light)
            let nwDark = (sampleLuma(H: H, u: -0.66, v: -0.84, gray: gray, w: w, h: h)
                        + sampleLuma(H: H, u: -0.84, v: -0.66, gray: gray, w: w, h: h)) * 0.5
            let otherLight = (
                sampleLuma(H: H, u: 0.66, v: -0.84, gray: gray, w: w, h: h) +
                sampleLuma(H: H, u: 0.84, v: -0.66, gray: gray, w: w, h: h) +
                sampleLuma(H: H, u: 0.66, v: 0.84, gray: gray, w: w, h: h) +
                sampleLuma(H: H, u: 0.84, v: 0.66, gray: gray, w: w, h: h) +
                sampleLuma(H: H, u: -0.66, v: 0.84, gray: gray, w: w, h: h) +
                sampleLuma(H: H, u: -0.84, v: 0.66, gray: gray, w: w, h: h)
            ) / 6.0

            rotations.append((otherLight - nwDark, H))
        }

        // Try best-scoring orientation first (and fallback to second just in case of glare)
        for (_, H) in rotations.sorted(by: { $0.score > $1.score }).prefix(2) {
            // Calibrate black/white luminance directly from the center hexagonal aperture
            var blackSum: Float = 0
            var whiteSum: Float = 0
            for k in 0..<8 {
                let ang = Float(k) * .pi / 4.0
                blackSum += sampleLuma(H: H, u: 0.052 * cos(ang), v: 0.052 * sin(ang), gray: gray, w: w, h: h)
                whiteSum += sampleLuma(H: H, u: 0.112 * cos(ang), v: 0.112 * sin(ang), gray: gray, w: w, h: h)
            }
            let blackRef = blackSum / 8.0
            let whiteRef = whiteSum / 8.0
            guard whiteRef - blackRef > 20 else { continue }

            // Try slight threshold offsets around midpoint for resilience under strong ambient light
            for bias: Float in [0.50, 0.45, 0.55] {
                let threshold = blackRef + (whiteRef - blackRef) * bias
                var bits = [UInt8]()
                bits.reserveCapacity(totalBitCount)

                for rIdx in 0..<ringRadii.count {
                    let r = ringRadii[rIdx]
                    let n = ringSectors[rIdx]
                    let step = (2.0 * Float.pi) / Float(n)
                    let stagger: Float = (rIdx % 2 == 1) ? 0.5 : 0.0

                    for s in 0..<n {
                        let theta = -Float.pi / 2.0 + (Float(s) + stagger) * step
                        // 3-point sub-sample along arc core for noise immunity
                        let dTheta = step * 0.12
                        let l0 = sampleLuma(H: H, u: r * cos(theta), v: r * sin(theta), gray: gray, w: w, h: h)
                        let l1 = sampleLuma(H: H, u: r * cos(theta - dTheta), v: r * sin(theta - dTheta), gray: gray, w: w, h: h)
                        let l2 = sampleLuma(H: H, u: r * cos(theta + dTheta), v: r * sin(theta + dTheta), gray: gray, w: w, h: h)
                        let avg = (l0 * 2.0 + l1 + l2) * 0.25
                        bits.append(avg < threshold ? 1 : 0)
                    }
                }

                if let payload = decodeBits(bits) {
                    return payload
                }
            }
        }

        return nil
    }

    private static func sampleLuma(H: simd_float3x3, u: Float, v: Float, gray: [UInt8], w: Int, h: Int) -> Float {
        let p = H * SIMD3<Float>(u, v, 1.0)
        guard abs(p.z) > 1e-6 else { return 255 }
        let fx = p.x / p.z
        let fy = p.y / p.z
        let ix = Int(floor(fx))
        let iy = Int(floor(fy))
        guard ix >= 0, iy >= 0, ix + 1 < w, iy + 1 < h else { return 255 }
        let dx = fx - Float(ix)
        let dy = fy - Float(iy)
        let c00 = Float(gray[iy * w + ix])
        let c10 = Float(gray[iy * w + ix + 1])
        let c01 = Float(gray[(iy + 1) * w + ix])
        let c11 = Float(gray[(iy + 1) * w + ix + 1])
        return (c00 * (1 - dx) + c10 * dx) * (1 - dy) + (c01 * (1 - dx) + c11 * dx) * dy
    }

    /// Solve 4-point planar homography H such that H * [u, v, 1]^T ~ [x, y, 1]^T.
    private static func computeHomography(src: [SIMD2<Float>], dst: [SIMD2<Float>]) -> simd_float3x3? {
        guard src.count == 4, dst.count == 4 else { return nil }
        var A = [[Double]](repeating: [Double](repeating: 0, count: 9), count: 8)
        for i in 0..<4 {
            let u = Double(src[i].x), v = Double(src[i].y)
            let x = Double(dst[i].x), y = Double(dst[i].y)
            A[2 * i]     = [u, v, 1, 0, 0, 0, -u * x, -v * x, x]
            A[2 * i + 1] = [0, 0, 0, u, v, 1, -u * y, -v * y, y]
        }

        // Gaussian elimination with partial pivoting
        for col in 0..<8 {
            var pivot = col
            for row in (col + 1)..<8 {
                if abs(A[row][col]) > abs(A[pivot][col]) { pivot = row }
            }
            guard abs(A[pivot][col]) > 1e-10 else { return nil }
            if pivot != col { A.swapAt(col, pivot) }

            let div = A[col][col]
            for j in col..<9 { A[col][j] /= div }

            for row in 0..<8 where row != col {
                let factor = A[row][col]
                for j in col..<9 { A[row][j] -= factor * A[col][j] }
            }
        }

        let h = (0..<8).map { Float(A[$0][8]) }
        // simd_float3x3 initializes by columns
        return simd_float3x3(
            SIMD3<Float>(h[0], h[3], h[6]),
            SIMD3<Float>(h[1], h[4], h[7]),
            SIMD3<Float>(h[2], h[5], 1.0)
        )
    }

    // MARK: - Helpers

    private static func parseIPv4(_ host: String) -> [UInt8]? {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4 else { return nil }
        var out: [UInt8] = []
        for p in parts {
            guard !p.isEmpty, p.allSatisfy(\.isNumber), let n = Int(p), n >= 0, n <= 255 else { return nil }
            out.append(UInt8(n))
        }
        return out
    }

    private static func hexToBytes(_ hex: String) -> [UInt8]? {
        guard hex.count % 2 == 0 else { return nil }
        var bytes: [UInt8] = []
        var idx = hex.startIndex
        while idx < hex.endIndex {
            let next = hex.index(idx, offsetBy: 2)
            guard let b = UInt8(hex[idx..<next], radix: 16) else { return nil }
            bytes.append(b)
            idx = next
        }
        return bytes
    }
}
