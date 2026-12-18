import { getPlatform } from "@/lib/platform";
import { UnifiWifiView } from "../unifi-views";
import { ubus } from "@/lib/router";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Wifi } from "lucide-react";
import { WifiActions } from "./wifi-actions";
import { StationActions } from "./station-actions";

function SignalBars({ signal }: { signal: number }) {
  const quality = signal > -60 ? "excellent" : signal > -75 ? "good" : "poor";
  const filled = quality === "excellent" ? 4 : quality === "good" ? 2 : 1;
  const color =
    quality === "excellent" ? "bg-green-400" : quality === "good" ? "bg-amber-400" : "bg-red-400";
  const textColor =
    quality === "excellent" ? "text-green-400" : quality === "good" ? "text-amber-400" : "text-red-400";
  return (
    <div className="flex items-end gap-0.5">
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className={`w-1 rounded-sm ${i <= filled ? color : "bg-white/10"}`}
          style={{ height: `${i * 3 + 3}px` }}
        />
      ))}
      <span className={`ml-1 text-xs ${textColor}`}>{signal} dBm</span>
    </div>
  );
}

function fmtBytes(bytes: number | undefined): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes < 1024 ** 4) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 4).toFixed(2)} TB`;
}

function ExperienceBadge({ signal, noise }: { signal: number; noise: number }) {
  const snr = signal - (noise || -95);
  const score = Math.max(20, Math.min(100, Math.round((snr / 40) * 100)));
  const cls =
    score >= 85
      ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
      : score >= 65
        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
        : "bg-red-500/15 text-red-400 border-red-500/30";
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[11px] font-mono font-medium ${cls}`}>
      {score}%
    </span>
  );
}

export default async function WifiPage() {
  if ((await getPlatform()) === "unifi") return <UnifiWifiView />;

  const [info1, info2, assoc1, assoc2, stat1, stat2, wifiIfaces, hostHints] = await Promise.all([
    ubus("iwinfo", "info", { device: "phy1-ap0" }).catch(() => null),
    ubus("iwinfo", "info", { device: "phy0-ap0" }).catch(() => null),
    ubus("iwinfo", "assoclist", { device: "phy1-ap0" }).catch(() => null),
    ubus("iwinfo", "assoclist", { device: "phy0-ap0" }).catch(() => null),
    ubus("network.device", "status", { name: "phy1-ap0" }).catch(() => null),
    ubus("network.device", "status", { name: "phy0-ap0" }).catch(() => null),
    ubus("uci", "get", { config: "wireless", type: "wifi-iface" }).catch(() => null),
    ubus("luci-rpc", "getHostHints", {}).catch(() => null),
  ]);

  // MAC → hostname from DHCP leases
  const hostnameByMac = new Map<string, string>();
  for (const [mac, hint] of Object.entries((hostHints ?? {}) as Record<string, { name?: string }>)) {
    if (hint?.name) hostnameByMac.set(mac.toUpperCase(), hint.name);
  }

  // Map SSID → configured PSK so the edit modal can show the live password.
  const keyBySsid = new Map<string, string>();
  for (const v of Object.values((wifiIfaces?.values ?? {}) as Record<string, { ssid?: string; key?: string }>)) {
    if (v?.ssid && v.key) keyBySsid.set(v.ssid, v.key);
  }

  const radios = [
    { info: info1, assoc: assoc1, dev: "phy1-ap0", stats: stat1?.statistics },
    { info: info2, assoc: assoc2, dev: "phy0-ap0", stats: stat2?.statistics },
  ].filter((r) => r.info);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">WiFi</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">Wireless radios and connected stations</p>
      </div>

      {radios.map(({ info: w, assoc, dev, stats }) => { const getHost = (mac: string) => hostnameByMac.get(mac.toUpperCase()); return (
        <div key={dev} className="space-y-4">
          <Card>
            <CardHeader>
              {/* Title row — stacks on mobile */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <Wifi className="w-4 h-4 text-[var(--foreground-muted)] shrink-0" />
                  <CardTitle>{w.frequency >= 5000 ? "5 GHz" : "2.4 GHz"} · {w.ssid}</CardTitle>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="success">Active</Badge>
                  <div className="flex-1 sm:flex-none">
                    <WifiActions device={dev} active={true} ssid={w.ssid} channel={w.channel} initialKey={keyBySsid.get(w.ssid) ?? ""} />
                  </div>
                </div>
              </div>
            </CardHeader>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
              {[
                ["BSSID", w.bssid],
                ["Channel", `${w.channel} (${w.frequency} MHz)`],
                ["TX Power", `${w.txpower} dBm`],
                ["Noise Floor", `${w.noise} dBm`],
                ["Mode", w.hwmodes_text],
                ["HT Mode", w.htmode],
                ["Country", w.country],
                ["Hardware", w.hardware?.name],
                ["Data received", fmtBytes(stats?.rx_bytes)],
                ["Data sent", fmtBytes(stats?.tx_bytes)],
                ["Packets RX / TX", `${(stats?.rx_packets ?? 0).toLocaleString()} / ${(stats?.tx_packets ?? 0).toLocaleString()}`],
              ].map(([label, val]) => (
                <div key={label}>
                  <p className="text-xs text-[var(--foreground-muted)] mb-0.5">{label}</p>
                  <p className="font-mono text-xs break-all">{val ?? "—"}</p>
                </div>
              ))}
            </div>
          </Card>

          {assoc?.results?.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Associated Stations ({assoc.results.length})</CardTitle>
              </CardHeader>

              {/* Mobile station cards */}
              <div className="sm:hidden divide-y divide-[var(--border)]">
                {assoc.results.map((s: {
                  mac: string; signal: number; noise: number;
                  tx?: { rate: number; packets?: number; bytes?: number };
                  rx?: { rate: number; packets?: number; bytes?: number };
                }) => (
                  <div key={s.mac} className="py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        {getHost(s.mac) && <p className="text-xs font-medium truncate">{getHost(s.mac)}</p>}
                        <span className="font-mono text-xs text-blue-300 truncate">{s.mac}</span>
                      </div>
                      <StationActions mac={s.mac} device={dev} />
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      <SignalBars signal={s.signal} />
                      <ExperienceBadge signal={s.signal} noise={s.noise} />
                      <span className="text-xs text-[var(--foreground-muted)]">{s.noise} dBm noise</span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                      {[
                        ["TX", s.tx?.rate ? `${(s.tx.rate / 1000).toFixed(0)} Mbps` : "—"],
                        ["RX", s.rx?.rate ? `${(s.rx.rate / 1000).toFixed(0)} Mbps` : "—"],
                        ["TX Data", fmtBytes(s.tx?.bytes)],
                        ["RX Data", fmtBytes(s.rx?.bytes)],
                      ].map(([lbl, v]) => (
                        <div key={lbl as string}>
                          <span className="text-[10px] text-[var(--foreground-muted)] uppercase tracking-wider">{lbl as string} </span>
                          <span className="text-xs font-mono">{v as string}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border)]">
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">MAC</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">Signal</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">Experience</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">Noise</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">TX Rate</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">RX Rate</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4 hidden md:table-cell">TX Pkts</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4 hidden md:table-cell">RX Pkts</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4 hidden lg:table-cell">TX Data</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4 hidden lg:table-cell">RX Data</th>
                      <th className="pb-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {assoc.results.map((s: {
                      mac: string; signal: number; noise: number;
                      tx?: { rate: number; packets?: number; bytes?: number };
                      rx?: { rate: number; packets?: number; bytes?: number };
                    }) => (
                      <tr key={s.mac} className="hover:bg-white/[0.02]">
                        <td className="py-2 pr-4">
                          {getHost(s.mac) && <p className="text-xs font-medium">{getHost(s.mac)}</p>}
                          <span className="font-mono text-xs text-blue-300">{s.mac}</span>
                        </td>
                        <td className="py-2 pr-4"><SignalBars signal={s.signal} /></td>
                        <td className="py-2 pr-4"><ExperienceBadge signal={s.signal} noise={s.noise} /></td>
                        <td className="py-2 pr-4 text-xs">{s.noise} dBm</td>
                        <td className="py-2 pr-4 text-xs">{s.tx?.rate ? `${(s.tx.rate / 1000).toFixed(0)} Mbps` : "—"}</td>
                        <td className="py-2 pr-4 text-xs">{s.rx?.rate ? `${(s.rx.rate / 1000).toFixed(0)} Mbps` : "—"}</td>
                        <td className="py-2 pr-4 text-xs hidden md:table-cell">{s.tx?.packets?.toLocaleString() ?? "—"}</td>
                        <td className="py-2 pr-4 text-xs hidden md:table-cell">{s.rx?.packets?.toLocaleString() ?? "—"}</td>
                        <td className="py-2 pr-4 text-xs hidden lg:table-cell">{fmtBytes(s.tx?.bytes)}</td>
                        <td className="py-2 pr-4 text-xs hidden lg:table-cell">{fmtBytes(s.rx?.bytes)}</td>
                        <td className="py-2 pl-2"><StationActions mac={s.mac} device={dev} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      ); })}
    </div>
  );
}
