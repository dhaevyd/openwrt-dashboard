import { ubus } from "./router";

export type MountPoint = {
  /** mount target, e.g. "/", "/mnt/sda1" */
  target: string;
  device: string;
  fs: string;
  used: number;
  free: number;
  size: number;
  /** used percent, 0-100 */
  percent: number;
};

export type BlockDevice = {
  dev: string;
  vendor?: string;
  model?: string;
  size?: number;
  removable?: boolean;
  type?: string;
  mount?: string;
};

export type UsbDevice = {
  name?: string;
  product?: string;
  vendor?: string;
  id?: string;
  /** block device path e.g. /dev/sda, when known */
  dev?: string;
};

export type StorageData = {
  mounts: MountPoint[];
  blockDevices: BlockDevice[];
  usbDevices: UsbDevice[];
};

// luci.getMountPoints replies { result: [{ device, mount, size, avail, free }] }
type RawMount = {
  device?: string;
  mount?: string;
  target?: string;
  size?: number | string;
  avail?: number | string;
  free?: number | string;
  used?: number | string;
  percent?: number | string;
  fs?: string;
  type?: string;
};

// luci.getBlockDevices replies a bare { "<dev>": { dev, size, ... } } map
type RawBlock = {
  dev?: string;
  vendor?: string;
  model?: string;
  size?: number | string;
  removable?: boolean;
  type?: string;
  mount?: string;
};

// luci.getUSBDevices replies { devices: [{ id, vid, pid, vendor, product, speed }] }
type RawUsb = {
  id?: string;
  vid?: string;
  pid?: string;
  name?: string;
  product?: string;
  vendor?: string;
  dev?: string;
};

function toNum(v: number | string | undefined): number {
  if (v == null) return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

// RAM-backed filesystems are not "storage" — hide them everywhere.
const MEMORY_FS = new Set(["tmpfs", "ramfs", "devtmpfs"]);

function isMemoryMount(device: string, fs: string): boolean {
  return MEMORY_FS.has(fs.toLowerCase()) || /^(tmpfs|ramfs|devtmpfs|none)$/i.test(device);
}

function normalizeMounts(raw: unknown): MountPoint[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = raw as any;
  const rows: RawMount[] = Array.isArray(data?.result)
    ? data.result
    : Array.isArray(data?.points)
      ? data.points
      : Array.isArray(data)
        ? data
        : [];

  return rows
    .map((m) => {
      const device = m.device ?? "—";
      const fs = m.fs ?? m.type ?? "";
      const size = toNum(m.size);
      const used = toNum(m.used);
      const free = m.free != null ? toNum(m.free) : toNum(m.avail);
      const usedCalc = used > 0 ? used : Math.max(size - free, 0);
      const percent = m.percent != null ? Math.round(toNum(m.percent)) : size > 0 ? Math.round((usedCalc / size) * 100) : 0;
      return {
        target: m.mount ?? m.target ?? "—",
        device,
        fs,
        used: usedCalc,
        free: free || Math.max(size - usedCalc, 0),
        size,
        percent: Math.min(percent, 100),
      };
    })
    .filter((m) => !isMemoryMount(m.device, m.fs));
}

function normalizeBlockDevices(raw: unknown): BlockDevice[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = raw as any;
  const rows: [string, RawBlock][] = Array.isArray(data?.devices)
    ? data.devices.map((d: RawBlock) => [d.dev ?? "", d])
    : data && typeof data === "object"
      ? Object.entries(data as Record<string, RawBlock>)
      : [];

  return rows.map(([key, d]) => ({
    dev: d.dev ?? key ?? "—",
    vendor: d.vendor,
    model: d.model,
    size: d.size != null ? toNum(d.size) : undefined,
    removable: Boolean(d.removable),
    type: d.type,
    mount: d.mount,
  }));
}

function normalizeUsbDevices(raw: unknown): UsbDevice[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = raw as any;
  const rows: RawUsb[] = (data?.devices ?? []).map((u: RawUsb) => u);
  return rows.map((u) => ({
    name: u.name ?? u.product,
    product: u.product,
    vendor: u.vendor,
    id: u.id ?? (u.vid && u.pid ? `${u.vid}:${u.pid}` : undefined),
    dev: u.dev,
  }));
}

/** Pull live mount points, block devices and USB devices from the router. */
export async function getStorage(): Promise<StorageData> {
  const [mountData, blockData, usbData] = await Promise.all([
    ubus("luci", "getMountPoints", {}).catch(() => null),
    ubus("luci", "getBlockDevices", {}).catch(() => null),
    ubus("luci", "getUSBDevices", {}).catch(() => null),
  ]);

  const mounts = normalizeMounts(mountData);
  const usbDevices = normalizeUsbDevices(usbData);

  // luci.getUSBDevices does not report the backing block device. Heuristically
  // bind USB devices to removable /dev/sd* mounts so a mounted USB disk is not
  // listed a second time as "physical drive / not mounted".
  const sdMounts = mounts.filter((m) => /^\/dev\/sd[a-z]/.test(m.device));
  let usbIdx = 0;
  const linkedUsb = usbDevices.map((u) => {
    if (u.dev) return u;
    const target = sdMounts[usbIdx];
    if (target) {
      usbIdx++;
      return { ...u, dev: target.device };
    }
    return u;
  });

  return {
    mounts,
    blockDevices: normalizeBlockDevices(blockData),
    usbDevices: linkedUsb,
  };
}
