import XCTest
@testable import D4rknetwork

final class D4rkOrbitCodecTests: XCTestCase {
    func testRoundTripIPv4WithCustomPort() {
        let input = D4rkOrbitPayload(
            serverURL: "http://192.168.1.10:3000",
            glyphSecret: "0123456789abcdef"
        )
        guard let bits = D4rkOrbitCodec.encodeBits(payload: input) else {
            return XCTFail("Failed to encode IPv4 payload")
        }
        XCTAssertEqual(bits.count, D4rkOrbitCodec.totalBitCount)
        // Cross-language parity with dashapp/lib/d4rk-orbit.ts golden vector
        XCTAssertEqual(bits.filter { $0 == 1 }.count, 274)
        let decoded = D4rkOrbitCodec.decodeBits(bits)
        XCTAssertEqual(decoded, input)
    }

    func testRoundTripHTTPSHostnameDefaultPort() {
        let input = D4rkOrbitPayload(
            serverURL: "https://dash.d4rknetwork.example",
            glyphSecret: "deadbeefcafebabe"
        )
        guard let bits = D4rkOrbitCodec.encodeBits(payload: input) else {
            return XCTFail("Failed to encode hostname payload")
        }
        let decoded = D4rkOrbitCodec.decodeBits(bits)
        XCTAssertEqual(decoded, input)
    }

    func testSingleBitFlipRejectedByCRC32() {
        let input = D4rkOrbitPayload(
            serverURL: "https://router.local:8443",
            glyphSecret: "a1b2c3d4e5f60718"
        )
        guard var bits = D4rkOrbitCodec.encodeBits(payload: input) else {
            return XCTFail("Failed to encode payload")
        }
        bits[123] ^= 1
        XCTAssertNil(D4rkOrbitCodec.decodeBits(bits), "Corrupted bit should fail CRC-32 verification")
    }
}
