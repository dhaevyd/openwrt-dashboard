import { ubus } from "@/lib/router";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { HardDrive, Usb, Database } from "lucide-react";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function UsageBar({ percent }: { percent: number }) {
  const color =
    percent >= 90
      ? "bg-red-500"
      : percent >= 70
      ? "bg-amber-400"
      : "bg-emerald-500";
  return (
    <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
      <div
        className={`h-full rounded-full transition-all ${color}`}
        style={{ width: `${Math.min(percent, 100)}%` }}
      />
    </div>
  );
}

export default async function StoragePage() {
  const [mountData, blockData, usbData] = await Promise.all([
    ubus("luci", "getMountPoints", {}).catch(() => null),
    ubus("luci", "getBlockDevices", {}).catch(() => null),
    ubus("luci", "getUSBDevices", {}).catch(() => null),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mountPoints: any[] = mountData?.points ?? null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blockDevices: any[] = blockData?.devices ?? null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const usbDevices: any[] = usbData?.devices ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Storage</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">
          Disks, mount points and connected USB devices
        </p>
      </div>

      {/* Mount Points */}
      <Card>
        <CardHeader>
          <CardTitle>Mount Points</CardTitle>
          <Database className="w-4 h-4 text-[var(--foreground-muted)]" />
        </CardHeader>
        {mountPoints === null ? (
          <p className="text-sm text-[var(--foreground-muted)]">
            No mount data available
          </p>
        ) : mountPoints.length === 0 ? (
          <p className="text-sm text-[var(--foreground-muted)]">
            No mount points found
          </p>
        ) : (
          <div className="space-y-3">
            {mountPoints.map((mp, i) => {
              const used = Number(mp.used ?? 0);
              const available = Number(mp.available ?? 0);
              const total = used + available;
              const percent = Number(mp.percent ?? (total > 0 ? Math.round((used / total) * 100) : 0));
              return (
                <div
                  key={i}
                  className="rounded-lg border border-[var(--border)] bg-white/[0.02] p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-sm text-[var(--foreground)]">
                        {mp.target ?? "—"}
                      </span>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-[var(--foreground-muted)]">
                          {mp.device ?? "—"}
                        </span>
                        {mp.fs && (
                          <Badge variant="muted" className="text-[10px] px-1 py-0">
                            {mp.fs}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-sm font-medium">{percent}%</span>
                      <div className="text-xs text-[var(--foreground-muted)]">
                        {formatBytes(used)} / {formatBytes(total)}
                      </div>
                    </div>
                  </div>
                  <UsageBar percent={percent} />
                  <div className="flex justify-between text-xs text-[var(--foreground-muted)]">
                    <span>Used: {formatBytes(used)}</span>
                    <span>Free: {formatBytes(available)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Block Devices */}
      <Card>
        <CardHeader>
          <CardTitle>Block Devices</CardTitle>
          <HardDrive className="w-4 h-4 text-[var(--foreground-muted)]" />
        </CardHeader>
        {blockDevices === null ? (
          <p className="text-sm text-[var(--foreground-muted)]">
            No block device data available
          </p>
        ) : blockDevices.length === 0 ? (
          <p className="text-sm text-[var(--foreground-muted)]">
            No block devices found
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {blockDevices.map((dev, i) => (
              <div
                key={i}
                className="rounded-lg border border-[var(--border)] bg-white/[0.02] p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm text-[var(--foreground)]">
                    {dev.dev ?? "—"}
                  </span>
                  {dev.removable && (
                    <Badge variant="muted" className="text-[10px] px-1.5 py-0 border-indigo-400/40 text-indigo-400">
                      Removable
                    </Badge>
                  )}
                </div>
                {(dev.vendor || dev.model) && (
                  <div className="text-xs text-[var(--foreground-muted)]">
                    {[dev.vendor, dev.model].filter(Boolean).join(" ")}
                  </div>
                )}
                {dev.size != null && (
                  <div className="text-xs font-medium text-[var(--foreground-muted)]">
                    {formatBytes(Number(dev.size))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* USB Devices */}
      <Card>
        <CardHeader>
          <CardTitle>USB Devices</CardTitle>
          <Usb className="w-4 h-4 text-[var(--foreground-muted)]" />
        </CardHeader>
        {usbDevices === null || usbDevices.length === 0 ? (
          <p className="text-sm text-[var(--foreground-muted)]">
            No USB devices connected
          </p>
        ) : (
          <div className="space-y-2">
            {usbDevices.map((usb, i) => (
              <div
                key={i}
                className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-white/[0.02] px-3 py-2"
              >
                <div>
                  <span className="text-sm text-[var(--foreground)]">
                    {usb.name ?? usb.product ?? "Unknown Device"}
                  </span>
                  {usb.vendor && (
                    <div className="text-xs text-[var(--foreground-muted)]">
                      {usb.vendor}
                    </div>
                  )}
                </div>
                {usb.id && (
                  <span className="font-mono text-xs text-[var(--foreground-muted)]">
                    {usb.id}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
