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

export default async function WifiPage() {
  const [info1, info2, assoc1, assoc2] = await Promise.all([
    ubus("iwinfo", "info", { device: "phy1-ap0" }).catch(() => null),
    ubus("iwinfo", "info", { device: "phy0-ap0" }).catch(() => null),
    ubus("iwinfo", "assoclist", { device: "phy1-ap0" }).catch(() => null),
    ubus("iwinfo", "assoclist", { device: "phy0-ap0" }).catch(() => null),
  ]);

  const radios = [
    { info: info1, assoc: assoc1, dev: "phy1-ap0" },
    { info: info2, assoc: assoc2, dev: "phy0-ap0" },
  ].filter((r) => r.info);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">WiFi</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">Wireless radios and connected stations</p>
      </div>

      {radios.map(({ info: w, assoc, dev }) => (
        <div key={dev} className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Wifi className="w-4 h-4 text-[var(--foreground-muted)]" />
                <CardTitle>{w.frequency >= 5000 ? "5 GHz" : "2.4 GHz"} · {w.ssid}</CardTitle>
              </div>
              <Badge variant="success">Active</Badge>
                  <WifiActions device={dev} active={true} ssid={w.ssid} channel={w.channel} />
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
              ].map(([label, val]) => (
                <div key={label}>
                  <p className="text-xs text-[var(--foreground-muted)] mb-0.5">{label}</p>
                  <p className="font-mono text-xs">{val ?? "—"}</p>
                </div>
              ))}
            </div>
          </Card>

          {assoc?.results?.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Associated Stations ({assoc.results.length})</CardTitle>
              </CardHeader>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border)]">
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">MAC</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">Signal</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4 hidden sm:table-cell">Noise</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">TX Rate</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4">RX Rate</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 pr-4 hidden md:table-cell">TX Pkts</th>
                      <th className="text-left text-xs text-[var(--foreground-muted)] pb-2 hidden md:table-cell">RX Pkts</th>
                      <th className="pb-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {assoc.results.map((s: {
                      mac: string; signal: number; noise: number;
                      tx?: { rate: number }; rx?: { rate: number };
                      tx_packets?: number; rx_packets?: number;
                    }) => (
                      <tr key={s.mac} className="hover:bg-white/[0.02] group">
                        <td className="py-2 pr-4 font-mono text-xs text-indigo-300">{s.mac}</td>
                        <td className="py-2 pr-4"><SignalBars signal={s.signal} /></td>
                        <td className="py-2 pr-4 text-xs hidden sm:table-cell">{s.noise} dBm</td>
                        <td className="py-2 pr-4 text-xs">{s.tx?.rate ? `${(s.tx.rate / 1000).toFixed(0)} Mbps` : "—"}</td>
                        <td className="py-2 pr-4 text-xs">{s.rx?.rate ? `${(s.rx.rate / 1000).toFixed(0)} Mbps` : "—"}</td>
                        <td className="py-2 pr-4 text-xs hidden md:table-cell">{s.tx_packets?.toLocaleString() ?? "—"}</td>
                        <td className="py-2 text-xs hidden md:table-cell">{s.rx_packets?.toLocaleString() ?? "—"}</td>
                        <td className="py-2 pl-2"><StationActions mac={s.mac} device={dev} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      ))}
    </div>
  );
}
