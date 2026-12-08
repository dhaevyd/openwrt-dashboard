import { ubus } from "@/lib/router";
import { StorageClient, type MountPoint, type BlockDevice, type UsbDevice } from "./storage-client";

export default async function StoragePage() {
  const [mountData, blockData, usbData] = await Promise.all([
    ubus("luci", "getMountPoints", {}).catch(() => null),
    ubus("luci", "getBlockDevices", {}).catch(() => null),
    ubus("luci", "getUSBDevices", {}).catch(() => null),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawMounts: any[] = mountData?.points ?? [];
  const mounts: MountPoint[] = rawMounts.map((mp) => {
    const used = Number(mp.used ?? 0);
    const free = Number(mp.available ?? mp.free ?? 0);
    const size = used + free;
    const percent = Number(mp.percent ?? (size > 0 ? Math.round((used / size) * 100) : 0));
    return {
      target: mp.target ?? "—",
      device: mp.device ?? "—",
      fs: mp.fs ?? mp.type ?? "",
      used,
      free,
      size,
      percent,
    };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blockDevices: BlockDevice[] = (blockData?.devices ?? []).map((d: any) => ({
    dev: d.dev ?? "—",
    vendor: d.vendor,
    model: d.model,
    size: d.size != null ? Number(d.size) : undefined,
    removable: Boolean(d.removable),
  }));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const usbDevices: UsbDevice[] = (usbData?.devices ?? []).map((u: any) => ({
    name: u.name,
    product: u.product,
    vendor: u.vendor,
    id: u.id,
  }));

  return <StorageClient mounts={mounts} blockDevices={blockDevices} usbDevices={usbDevices} />;
}
