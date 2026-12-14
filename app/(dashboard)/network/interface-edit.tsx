"use client";
import { useEscape } from "@/lib/use-escape";
import { useState } from "react";
import { Pencil, X } from "lucide-react";

export type InterfaceConfig = {
  section: string;
  proto?: string;
  device?: string;
  ipaddr?: string;
  netmask?: string;
  gateway?: string;
  dns?: string;
  mtu?: string;
};

const PROTOCOLS = ["static", "dhcp", "dhcpv6", "pppoe", "none"];

const inputCls = "w-full bg-[var(--background)] border border-[var(--border)] rounded px-2.5 py-1.5 text-sm font-mono focus:outline-none focus:border-indigo-500";

export function InterfaceEdit({ iface }: { iface: InterfaceConfig }) {
  const [open, setOpen] = useState(false);
  useEscape(open, () => setOpen(false));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    proto: iface.proto ?? "static",
    device: iface.device ?? "",
    ipaddr: iface.ipaddr ?? "",
    netmask: iface.netmask ?? "",
    gateway: iface.gateway ?? "",
    dns: iface.dns ?? "",
    mtu: iface.mtu ?? "",
  });

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save() {
    setSaving(true);
    setError("");
    // empty inputs that had a value before get deleted from uci instead of written blank
    const values: Record<string, string> = {};
    const unset: string[] = [];
    const original: Record<string, string> = {
      proto: iface.proto ?? "",
      device: iface.device ?? "",
      ipaddr: iface.ipaddr ?? "",
      netmask: iface.netmask ?? "",
      gateway: iface.gateway ?? "",
      dns: iface.dns ?? "",
      mtu: iface.mtu ?? "",
    };
    for (const [k, v] of Object.entries(form)) {
      const val = v.trim();
      if (val === "") {
        if (original[k]?.trim()) unset.push(k);
        continue;
      }
      if (val !== original[k]?.trim()) values[k] = val;
    }
    if (values.proto && values.proto !== "static") {
      // non-static protos don't take a manual netmask/ipaddr
      delete values.netmask;
    }

    const res = await fetch("/api/router/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "interface_save", params: { section: iface.section, values, unset } }),
    });
    const data = await res.json();
    if (data.ok) {
      setOpen(false);
      window.location.reload();
    } else {
      setError(data.error ?? "Save failed");
    }
    setSaving(false);
  }

  return (
    <>
      <button
        onClick={() => { setOpen(true); setError(""); }}
        title="Edit interface"
        className="text-[var(--foreground-muted)] hover:text-indigo-400 transition-colors px-1"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-6 mx-4">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-base font-semibold">
                Edit interface <span className="font-mono text-indigo-400">{iface.section}</span>
              </h3>
              <button onClick={() => setOpen(false)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Protocol</label>
                <select value={form.proto} onChange={set("proto")} className={inputCls}>
                  {PROTOCOLS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Device</label>
                <input value={form.device} onChange={set("device")} placeholder="br-lan / eth0.2" className={inputCls} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">IPv4 address</label>
                  <input value={form.ipaddr} onChange={set("ipaddr")} placeholder="192.168.2.1/24" className={inputCls} />
                </div>
                <div>
                  <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Netmask</label>
                  <input value={form.netmask} onChange={set("netmask")} placeholder="255.255.255.0" className={inputCls} />
                </div>
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">Gateway</label>
                <input value={form.gateway} onChange={set("gateway")} placeholder="192.168.2.254" className={inputCls} />
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">DNS (space separated)</label>
                <input value={form.dns} onChange={set("dns")} placeholder="1.1.1.1 8.8.8.8" className={inputCls} />
              </div>
              <div>
                <label className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">MTU</label>
                <input value={form.mtu} onChange={set("mtu")} placeholder="1500" className={inputCls} />
              </div>
            </div>

            {error && <p className="text-xs text-red-400 mt-3">{error}</p>}

            <div className="flex items-center justify-end gap-2 mt-6">
              <button onClick={() => setOpen(false)} className="text-sm px-3 py-1.5 rounded text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors">
                Cancel
              </button>
              <button
                onClick={save}
                disabled={saving}
                className="text-sm bg-indigo-500 hover:bg-indigo-600 text-white px-4 py-1.5 rounded disabled:opacity-50 transition-colors"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
