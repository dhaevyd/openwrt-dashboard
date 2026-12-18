"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  LayoutDashboard, Users, Network, Shield, ShieldAlert, Wifi,
  Settings, Activity, TerminalSquare, HardDrive, FolderOpen, Container, Lock, Search,
} from "lucide-react";
import { useEscape } from "@/lib/use-escape";

const PAGES = [
  { href: "/", label: "Overview", group: "Network", keywords: "home status cpu memory bandwidth", icon: LayoutDashboard },
  { href: "/clients", label: "Clients", group: "Network", keywords: "devices leases dhcp mac wol", icon: Users },
  { href: "/network", label: "Network", group: "Network", keywords: "interfaces wan lan routes port forward dhcp", icon: Network },
  { href: "/wifi", label: "WiFi", group: "Network", keywords: "wireless ssid radio stations", icon: Wifi },
  { href: "/firewall", label: "Firewall", group: "Network", keywords: "rules zones nat", icon: Shield },
  { href: "/adguard", label: "AdGuard", group: "Network", keywords: "dns adblock filters rewrites", icon: ShieldAlert },
  { href: "/vpn", label: "VPN", group: "Network", keywords: "wireguard tunnels routing pbr providers", icon: Lock },
  { href: "/containers", label: "Containers", group: "Infrastructure", keywords: "lxc docker", icon: Container },
  { href: "/storage", label: "Storage", group: "Infrastructure", keywords: "disks mounts usb", icon: HardDrive },
  { href: "/files", label: "Files", group: "Infrastructure", keywords: "browser editor upload download usb", icon: FolderOpen },
  { href: "/logs", label: "Activity", group: "System", keywords: "logs syslog kernel", icon: Activity },
  { href: "/diagnostics", label: "Diagnostics", group: "System", keywords: "ping traceroute nslookup", icon: TerminalSquare },
  { href: "/settings", label: "Settings", group: "System", keywords: "services packages password timezone reboot", icon: Settings },
];

export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
        setQuery("");
        setIdx(0);
      }
    };
    const onOpen = () => {
      setOpen(true);
      setQuery("");
      setIdx(0);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("d4rk:open-palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("d4rk:open-palette", onOpen);
    };
  }, []);

  useEscape(open, () => setOpen(false));

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PAGES;
    return PAGES.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.group.toLowerCase().includes(q) ||
        p.keywords.includes(q),
    );
  }, [query]);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-start justify-center pt-[15vh] bg-black/60 backdrop-blur-sm p-4"
      onClick={(e) => e.target === e.currentTarget && setOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick navigation"
        className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--border)]">
          <Search className="w-4 h-4 text-[var(--foreground-muted)] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx((i) => (matches.length ? (i + 1) % matches.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx((i) => (matches.length ? (i - 1 + matches.length) % matches.length : 0));
              } else if (e.key === "Enter" && matches[idx]) {
                e.preventDefault();
                go(matches[idx].href);
              }
            }}
            placeholder="Jump to page… (e.g. vpn, firewall, ping)"
            className="w-full bg-transparent text-sm focus:outline-none text-[var(--foreground)] placeholder:text-[var(--foreground-muted)]"
          />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--foreground-muted)] font-mono">
            ESC
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {matches.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[var(--foreground-muted)]">
              No matching pages
            </div>
          ) : (
            matches.map((item, i) => {
              const Icon = item.icon;
              const active = i === idx;
              return (
                <button
                  key={item.href}
                  type="button"
                  onMouseEnter={() => setIdx(i)}
                  onClick={() => go(item.href)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
                    active
                      ? "bg-blue-500/15 text-[var(--nav-active-text)]"
                      : "text-[var(--foreground-muted)] hover:bg-[var(--nav-hover)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  <span className="text-[10px] uppercase tracking-wider opacity-60">{item.group}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
