/**
 * D4rkOrbit v1 — Novel concentric polar-orbital 2D optical pairing glyph.
 *
 * Unlike square matrix codes (QR, DataMatrix, Aztec), D4rkOrbit arranges 510 bits
 * across 10 staggered concentric orbital rings with uniform physical arc density,
 * framed by 4 circular corner fiducial bullseyes, an asymmetric NW compass beacon
 * for rotation locking, and a hexagonal center aperture for luminance calibration.
 *
 * Both this TypeScript encoder/decoder and the Swift iOS camera decoder
 * (`mobile/D4rknetwork/Core/D4rkOrbitCodec.swift`) implement this exact spec.
 */

export const D4RK_ORBIT_MAGIC = 0xd4;
export const D4RK_ORBIT_VERSION = 1;
export const D4RK_ORBIT_PAYLOAD_BYTES = 63; // 59 payload + 4 CRC-32 = 504 bits
export const D4RK_ORBIT_SYNC_BITS = [1, 0, 1, 0, 1, 0] as const;
export const D4RK_ORBIT_TOTAL_BITS = 510; // 504 + 6 sync bits
export const D4RK_ORBIT_WHITEN_SEED = 0xd42c02b1;

/** Normalized ring radii inside [-1, 1] x [-1, 1]. */
export const D4RK_ORBIT_RING_RADII = [
  0.22, 0.285, 0.35, 0.415, 0.48, 0.545, 0.61, 0.675, 0.74, 0.805,
] as const;

/** Sector counts per ring (sum = 510 bits; near-constant physical arc length). */
export const D4RK_ORBIT_RING_SECTORS = [
  24, 30, 36, 42, 48, 54, 60, 66, 72, 78,
] as const;

/** Normalized corner bullseye anchor positions. */
export const D4RK_ORBIT_ANCHORS = {
  nw: { x: -0.84, y: -0.84 },
  ne: { x: 0.84, y: -0.84 },
  se: { x: 0.84, y: 0.84 },
  sw: { x: -0.84, y: 0.84 },
} as const;

/** Two high-contrast orientation pips adjacent to NW anchor for 0° rotation lock. */
export const D4RK_ORBIT_NW_PIPS = [
  { x: -0.66, y: -0.84 },
  { x: -0.84, y: -0.66 },
] as const;

export interface D4rkOrbitPayload {
  serverUrl: string;
  /** 16 lowercase hex chars (8 bytes = 64 bits). */
  glyphSecret: string;
}

export interface EncodedD4rkOrbit {
  version: number;
  ringRadii: readonly number[];
  ringSectors: readonly number[];
  /** Bit array of length 510 (0 or 1). */
  bits: number[];
  /** Raw unwhitened packet bytes (hex, 63 bytes) for diagnostics/testing. */
  packetHex: string;
  /** Standalone high-contrast SVG markup ready for rendering on screen. */
  svg: string;
}

// IEEE 802.3 CRC-32 lookup table (polynomial 0xEDB88320)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Deterministic xorshift32 whitening mask (identical in Swift). */
export function applyWhitening(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let state = D4RK_ORBIT_WHITEN_SEED >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    state ^= (state << 13) >>> 0;
    state ^= state >>> 17;
    state ^= (state << 5) >>> 0;
    state = state >>> 0;
    out[i] = bytes[i] ^ (state & 0xff);
  }
  return out;
}

function parseIPv4(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{16}$/.test(clean)) {
    throw new Error("glyphSecret must be exactly 16 hex characters (8 bytes)");
  }
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Pack a serverUrl + 8-byte glyphSecret into the 63-byte unwhitened packet. */
export function packD4rkOrbitPacket(payload: D4rkOrbitPayload): Uint8Array {
  const parsed = new URL(payload.serverUrl.trim());
  const isHTTPS = parsed.protocol === "https:";
  if (!isHTTPS && parsed.protocol !== "http:") {
    throw new Error("Server URL must start with http:// or https://");
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) throw new Error("Server URL must include a host");

  const defaultPort = isHTTPS ? 443 : 80;
  const explicitPort = parsed.port ? Number(parsed.port) : defaultPort;
  if (!Number.isInteger(explicitPort) || explicitPort < 1 || explicitPort > 65535) {
    throw new Error("Invalid port in server URL");
  }
  const hasCustomPort = explicitPort !== defaultPort;

  const ipv4 = parseIPv4(host);
  const hostType = ipv4 ? 0 : 1; // 0 = IPv4, 1 = UTF-8 hostname
  const hostBytes = ipv4 ? new Uint8Array(ipv4) : new TextEncoder().encode(host);

  const maxHostLen = hasCustomPort ? 46 : 48;
  if (!ipv4 && (hostBytes.length < 1 || hostBytes.length > maxHostLen)) {
    throw new Error(`Hostname too long for D4rkOrbit v1 (max ${maxHostLen} bytes)`);
  }

  const secretBytes = hexToBytes(payload.glyphSecret);
  const packet = new Uint8Array(D4RK_ORBIT_PAYLOAD_BYTES);

  // Header
  packet[0] = D4RK_ORBIT_MAGIC;
  const flags = (isHTTPS ? 0x01 : 0x00) | (hasCustomPort ? 0x02 : 0x00) | ((hostType & 0x03) << 2);
  packet[1] = ((D4RK_ORBIT_VERSION & 0x0f) << 4) | (flags & 0x0f);

  // 8-byte secret
  packet.set(secretBytes, 2);

  // Host + optional custom port
  let offset = 10;
  if (ipv4) {
    packet.set(hostBytes, offset);
    offset += 4;
  } else {
    packet[offset++] = hostBytes.length;
    packet.set(hostBytes, offset);
    offset += hostBytes.length;
  }

  if (hasCustomPort) {
    packet[offset++] = (explicitPort >>> 8) & 0xff;
    packet[offset++] = explicitPort & 0xff;
  }

  // CRC-32 over bytes 0..58 stored big-endian in bytes 59..62
  const checksum = crc32(packet.subarray(0, 59));
  packet[59] = (checksum >>> 24) & 0xff;
  packet[60] = (checksum >>> 16) & 0xff;
  packet[61] = (checksum >>> 8) & 0xff;
  packet[62] = checksum & 0xff;

  return packet;
}

/** Decode 510 raw orbital bits back into a verified D4rkOrbitPayload (or null). */
export function decodeD4rkOrbitBits(bits: readonly number[]): D4rkOrbitPayload | null {
  if (bits.length !== D4RK_ORBIT_TOTAL_BITS) return null;

  // Verify trailing sync bits (101010)
  for (let i = 0; i < D4RK_ORBIT_SYNC_BITS.length; i++) {
    if ((bits[504 + i] ? 1 : 0) !== D4RK_ORBIT_SYNC_BITS[i]) return null;
  }

  const whitened = new Uint8Array(D4RK_ORBIT_PAYLOAD_BYTES);
  for (let b = 0; b < D4RK_ORBIT_PAYLOAD_BYTES; b++) {
    let val = 0;
    for (let k = 0; k < 8; k++) {
      val = (val << 1) | (bits[b * 8 + k] ? 1 : 0);
    }
    whitened[b] = val;
  }

  const packet = applyWhitening(whitened);
  if (packet[0] !== D4RK_ORBIT_MAGIC) return null;

  const version = (packet[1] >>> 4) & 0x0f;
  if (version !== D4RK_ORBIT_VERSION) return null;

  const expectedCrc =
    (((packet[59] << 24) | (packet[60] << 16) | (packet[61] << 8) | packet[62]) >>> 0);
  const actualCrc = crc32(packet.subarray(0, 59));
  if (expectedCrc !== actualCrc) return null;

  const flags = packet[1] & 0x0f;
  const isHTTPS = Boolean(flags & 0x01);
  const hasCustomPort = Boolean(flags & 0x02);
  const hostType = (flags >>> 2) & 0x03;

  const glyphSecret = bytesToHex(packet.subarray(2, 10));

  let offset = 10;
  let host: string;
  if (hostType === 0) {
    host = `${packet[offset]}.${packet[offset + 1]}.${packet[offset + 2]}.${packet[offset + 3]}`;
    offset += 4;
  } else if (hostType === 1) {
    const len = packet[offset++];
    if (len < 1 || offset + len + (hasCustomPort ? 2 : 0) > 59) return null;
    host = new TextDecoder().decode(packet.subarray(offset, offset + len));
    offset += len;
  } else {
    return null;
  }

  let portSuffix = "";
  if (hasCustomPort) {
    const port = (packet[offset] << 8) | packet[offset + 1];
    if (port < 1 || port > 65535) return null;
    portSuffix = `:${port}`;
  }

  const scheme = isHTTPS ? "https" : "http";
  return {
    serverUrl: `${scheme}://${host}${portSuffix}`,
    glyphSecret,
  };
}

/** Compute normalized (x, y) center coordinate for bit (ringIdx, sectorIdx). */
export function orbitCellPoint(ringIdx: number, sectorIdx: number): { x: number; y: number; theta: number } {
  const r = D4RK_ORBIT_RING_RADII[ringIdx];
  const n = D4RK_ORBIT_RING_SECTORS[ringIdx];
  const stagger = ringIdx % 2 === 1 ? 0.5 : 0;
  const theta = -Math.PI / 2 + ((sectorIdx + stagger) * 2 * Math.PI) / n;
  return {
    x: r * Math.cos(theta),
    y: r * Math.sin(theta),
    theta,
  };
}

function fmt(n: number): string {
  return n.toFixed(2);
}

/** Render the D4rkOrbit v1 glyph as a crisp high-contrast SVG (1000x1000). */
export function renderD4rkOrbitSvg(bits: readonly number[]): string {
  const CX = 500;
  const CY = 500;
  const SCALE = 440; // normalized [-1, 1] -> [60, 940] (60-unit quiet zone)
  const BG = "#FAF9F6";
  const INK = "#0B0D17";
  const TRACK = "#0B0D17";

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" role="img" aria-label="D4rkOrbit Pairing Glyph">`,
  );
  // Pure high-contrast light field for reliable camera sampling
  parts.push(`<rect x="0" y="0" width="1000" height="1000" rx="48" fill="${BG}"/>`);

  // Subtle decorative outer telemetry ring (outside all data & anchors, low contrast)
  parts.push(
    `<circle cx="${CX}" cy="${CY}" r="${fmt(0.848 * SCALE)}" fill="none" stroke="#6366F1" stroke-width="2" stroke-opacity="0.22" stroke-dasharray="10 14"/>`,
  );

  // Faint orbital guide rails (7% opacity — visible to human eye, invisible to luma threshold)
  for (const r of D4RK_ORBIT_RING_RADII) {
    parts.push(
      `<circle cx="${CX}" cy="${CY}" r="${fmt(r * SCALE)}" fill="none" stroke="${TRACK}" stroke-width="1.5" stroke-opacity="0.07"/>`,
    );
  }

  // 10 concentric orbital bit rings
  const arcStroke = fmt(0.044 * SCALE);
  let bitIdx = 0;
  for (let rIdx = 0; rIdx < D4RK_ORBIT_RING_RADII.length; rIdx++) {
    const rPx = D4RK_ORBIT_RING_RADII[rIdx] * SCALE;
    const count = D4RK_ORBIT_RING_SECTORS[rIdx];
    const step = (2 * Math.PI) / count;
    const halfArc = step * 0.31; // 62% angular fill, 38% crisp separation
    const stagger = rIdx % 2 === 1 ? 0.5 : 0;

    for (let s = 0; s < count; s++) {
      const bit = bits[bitIdx++] ?? 0;
      if (!bit) continue;
      const centerAngle = -Math.PI / 2 + (s + stagger) * step;
      const a0 = centerAngle - halfArc;
      const a1 = centerAngle + halfArc;
      const x0 = CX + rPx * Math.cos(a0);
      const y0 = CY + rPx * Math.sin(a0);
      const x1 = CX + rPx * Math.cos(a1);
      const y1 = CY + rPx * Math.sin(a1);
      parts.push(
        `<path d="M ${fmt(x0)} ${fmt(y0)} A ${fmt(rPx)} ${fmt(rPx)} 0 0 1 ${fmt(x1)} ${fmt(y1)}" fill="none" stroke="${INK}" stroke-width="${arcStroke}" stroke-linecap="round"/>`,
      );
    }
  }

  // Center Hexagonal Aperture Core (brand signature + local white/black calibration reference)
  const hexR = 0.088 * SCALE;
  const hexPts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    hexPts.push(`${fmt(CX + hexR * Math.cos(a))},${fmt(CY + hexR * Math.sin(a))}`);
  }
  parts.push(`<circle cx="${CX}" cy="${CY}" r="${fmt(0.155 * SCALE)}" fill="none" stroke="${INK}" stroke-width="${fmt(0.014 * SCALE)}"/>`);
  parts.push(`<circle cx="${CX}" cy="${CY}" r="${fmt(0.132 * SCALE)}" fill="${BG}"/>`);
  parts.push(`<polygon points="${hexPts.join(" ")}" fill="${INK}"/>`);
  // Subtle indigo core spark (small enough not to affect center dark calibration average)
  parts.push(`<circle cx="${CX}" cy="${CY}" r="${fmt(0.022 * SCALE)}" fill="#6366F1"/>`);

  // 4 Symmetric Circular Bullseye Fiducial Anchors (1:1:1:1:1 black-white-black profile)
  const outerR = 0.102 * SCALE;
  const outerStroke = 0.028 * SCALE;
  const innerDotR = 0.042 * SCALE;
  for (const pos of Object.values(D4RK_ORBIT_ANCHORS)) {
    const ax = CX + pos.x * SCALE;
    const ay = CY + pos.y * SCALE;
    parts.push(`<circle cx="${fmt(ax)}" cy="${fmt(ay)}" r="${fmt(outerR)}" fill="${BG}" stroke="${INK}" stroke-width="${fmt(outerStroke)}"/>`);
    parts.push(`<circle cx="${fmt(ax)}" cy="${fmt(ay)}" r="${fmt(innerDotR)}" fill="${INK}"/>`);
  }

  // 2 Asymmetric NW Orientation Beacon Pips (uniquely locks 0° rotation)
  const pipR = 0.036 * SCALE;
  for (const pip of D4RK_ORBIT_NW_PIPS) {
    const px = CX + pip.x * SCALE;
    const py = CY + pip.y * SCALE;
    // Rotated diamond pip for unmistakable sci-fi compass flair
    const pts = [
      `${fmt(px)},${fmt(py - pipR)}`,
      `${fmt(px + pipR)},${fmt(py)}`,
      `${fmt(px)},${fmt(py + pipR)}`,
      `${fmt(px - pipR)},${fmt(py)}`,
    ].join(" ");
    parts.push(`<polygon points="${pts}" fill="${INK}"/>`);
  }

  parts.push(`</svg>`);
  return parts.join("");
}

/** High-level helper: encode payload -> bits + SVG. */
export function encodeD4rkOrbit(payload: D4rkOrbitPayload): EncodedD4rkOrbit {
  const packet = packD4rkOrbitPacket(payload);
  const whitened = applyWhitening(packet);

  const bits: number[] = [];
  for (let i = 0; i < whitened.length; i++) {
    const byte = whitened[i];
    for (let k = 7; k >= 0; k--) {
      bits.push((byte >>> k) & 1);
    }
  }
  for (const s of D4RK_ORBIT_SYNC_BITS) {
    bits.push(s);
  }

  return {
    version: D4RK_ORBIT_VERSION,
    ringRadii: D4RK_ORBIT_RING_RADII,
    ringSectors: D4RK_ORBIT_RING_SECTORS,
    bits,
    packetHex: bytesToHex(packet),
    svg: renderD4rkOrbitSvg(bits),
  };
}
