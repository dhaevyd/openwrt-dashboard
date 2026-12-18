"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clsx } from "clsx";
import {
  LayoutDashboard, Users, Network, Shield, ShieldAlert, Wifi,
  Settings, Activity, TerminalSquare, Sun, Moon, Menu, X,
  HardDrive, FolderOpen, Container, Lock, LogOut, Search, PanelLeftClose, PanelLeftOpen,
} from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { useEscape } from "@/lib/use-escape";

function LogoMark() {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/icon.png" alt="" className="logo-mark w-full h-full rounded-lg object-cover" />;
}

const navGroups = [
  {
    label: "NETWORK",
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard },
      { href: "/clients", label: "Clients", icon: Users },
      { href: "/network", label: "Network", icon: Network },
      { href: "/wifi", label: "WiFi", icon: Wifi },
      { href: "/firewall", label: "Firewall", icon: Shield },
      { href: "/adguard", label: "AdGuard", icon: ShieldAlert },
      { href: "/vpn", label: "VPN", icon: Lock },
    ],
  },
  {
    label: "INFRASTRUCTURE",
    items: [
      { href: "/containers", label: "Containers", icon: Container },
      { href: "/storage", label: "Storage", icon: HardDrive },
      { href: "/files", label: "Files", icon: FolderOpen },
    ],
  },
  {
    label: "SYSTEM",
    items: [
      { href: "/logs", label: "Activity", icon: Activity },
      { href: "/diagnostics", label: "Diagnostics", icon: TerminalSquare },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

// Pages with a UniFi implementation.
const UNIFI_PAGES = new Set(["/", "/clients", "/network", "/wifi", "/firewall", "/vpn", "/logs", "/settings"]);

export function Sidebar({
  routerName,
  routerAddress,
  authEnabled = true,
  platform = "openwrt",
}: {
  routerName: string;
  routerAddress: string;
  authEnabled?: boolean;
  platform?: "openwrt" | "unifi";
}) {
  const groups = navGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => platform !== "unifi" || UNIFI_PAGES.has(i.href)) }))
    .filter((g) => g.items.length > 0);
  const allHrefs = groups.flatMap((g) => g.items.map((i) => i.href));
  const path = usePathname();
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEscape(open, () => setOpen(false));

  // Lock background page scroll while mobile menu drawer is open.
  useEffect(() => {
    if (!open) return;
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, [open]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("d4rk_sidebar_collapsed") === "1";
      setCollapsed(saved);
      document.documentElement.style.setProperty("--sidebar-w", saved ? "4rem" : "14rem");
    } catch {
      /* ignore */
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem("d4rk_sidebar_collapsed", next ? "1" : "0"); } catch { /* ignore */ }
      document.documentElement.style.setProperty("--sidebar-w", next ? "4rem" : "14rem");
      return next;
    });
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  };

  useEffect(() => {
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      if (i >= allHrefs.length) return;
      const href = allHrefs[i++];
      if (href !== path) router.prefetch(href);
      timer = setTimeout(step, 700);
    };
    timer = setTimeout(step, 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const AddressPill = () => (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--nav-hover)] px-2.5 py-1 text-[10px] font-mono text-[var(--foreground-muted)]"
      title="Router address (ROUTER_URL)"
    >
      <span className={clsx("w-1.5 h-1.5 rounded-full", routerAddress ? "bg-emerald-400/90" : "bg-amber-400/90")} />
      {routerAddress || "not configured"}
    </span>
  );

  const NavLinks = ({ onClick, compact = false }: { onClick?: () => void; compact?: boolean }) => (
    <>
      {groups.map((group) => (
        <div key={group.label} className={compact ? "mb-3 last:mb-0" : "mb-4 last:mb-0"}>
          {!compact && (
            <div className="px-3 pt-3 pb-2 text-[10px] font-semibold tracking-widest text-[var(--foreground-muted)] opacity-60">
              {group.label}
            </div>
          )}
          <div className="space-y-0.5">
            {group.items.map(({ href, label, icon: Icon }) => {
              const active = href === "/" ? path === "/" : path.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={onClick}
                  title={compact ? label : undefined}
                  className={clsx(
                    "flex items-center rounded-lg text-sm transition-colors",
                    compact ? "justify-center p-2.5" : "gap-3 px-3 py-2",
                    active
                      ? "bg-blue-500/15 text-[var(--nav-active-text)] font-medium"
                      : "text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)]"
                  )}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!compact && label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );

  return (
    <>
      {/* Mobile topbar */}
      <div className="md:hidden fixed top-0 left-0 right-0 z-30 h-14 flex items-center justify-between px-4 border-b border-[var(--border)] bg-[var(--surface)]">
        <Link href="/" className="flex items-center gap-2">
          <div className="w-7 h-7 shrink-0 flex items-center justify-center">
            <LogoMark />
          </div>
          <span className="text-sm font-semibold text-[var(--foreground)]">{routerName}</span>
        </Link>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("d4rk:open-palette"))}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
            aria-label="Quick jump"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            onClick={toggle}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
            aria-label="Toggle theme"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setOpen(true)}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Mobile overlay */}
      {open && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/50"
          onClick={() => setOpen(false)}
        />
      )}

      {/* Mobile drawer (right side) */}
      <div className={clsx(
        "md:hidden fixed top-0 right-0 h-full w-64 z-50 flex flex-col border-l border-[var(--border)] bg-[var(--surface)] transition-transform duration-200",
        open ? "translate-x-0" : "translate-x-full"
      )}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <Link href="/" onClick={() => setOpen(false)} className="flex items-center gap-2.5">
            <div className="w-7 h-7 shrink-0 flex items-center justify-center">
              <LogoMark />
            </div>
            <div className="text-sm font-semibold text-[var(--foreground)]">{routerName}</div>
          </Link>
          <button
            onClick={() => setOpen(false)}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <nav className="flex-1 px-3 py-4 overflow-y-auto overscroll-contain">
          <NavLinks onClick={() => setOpen(false)} />
        </nav>
        <div className="px-5 py-4 border-t border-[var(--border)] flex items-center justify-between gap-2">
          <AddressPill />
          {authEnabled && (
            <button
              onClick={() => void logout()}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-red-300 hover:bg-[var(--nav-hover)] transition-colors"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Desktop sidebar (collapsible icon rail) */}
      <aside
        className={clsx(
          "hidden md:flex fixed left-0 top-0 h-screen flex-col border-r border-[var(--border)] bg-[var(--surface)] transition-[width] duration-200 z-30",
          collapsed ? "w-16" : "w-56",
        )}
      >
        <div className={clsx("flex items-center border-b border-[var(--border)]", collapsed ? "justify-center px-2 py-4" : "justify-between px-4 py-4")}>
          <Link href="/" title={routerName} className="flex items-center gap-2.5 min-w-0 hover:opacity-90 transition-opacity">
            <div className="w-7 h-7 shrink-0 flex items-center justify-center">
              <LogoMark />
            </div>
            {!collapsed && <div className="text-sm font-semibold text-[var(--foreground)] truncate">{routerName}</div>}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors shrink-0"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className={clsx("pt-3", collapsed ? "px-2" : "px-3")}>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("d4rk:open-palette"))}
            title="Quick jump (⌘K)"
            className={clsx(
              "w-full flex items-center rounded-lg border border-[var(--border)] bg-[var(--background)]/60 text-xs text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors",
              collapsed ? "justify-center p-2" : "justify-between px-3 py-1.5",
            )}
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5" />
              {!collapsed && "Quick jump"}
            </span>
            {!collapsed && <kbd className="text-[10px] font-mono opacity-70">⌘K</kbd>}
          </button>
        </div>

        <nav className={clsx("flex-1 py-2 space-y-0.5 overflow-y-auto", collapsed ? "px-2" : "px-3")}>
          <NavLinks compact={collapsed} />
        </nav>

        <div className={clsx("border-t border-[var(--border)] flex items-center gap-2", collapsed ? "flex-col py-3 px-2" : "justify-between px-4 py-3.5")}>
          {!collapsed && <AddressPill />}
          <div className={clsx("flex items-center gap-1", collapsed && "flex-col")}>
            {collapsed && (
              <button
                type="button"
                onClick={toggleCollapsed}
                title="Expand sidebar"
                aria-label="Expand sidebar"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
              >
                <PanelLeftOpen className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={toggle}
              title="Toggle theme"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
              aria-label="Toggle theme"
            >
              {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            {authEnabled && (
              <button
                onClick={() => void logout()}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-red-300 hover:bg-[var(--nav-hover)] transition-colors"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
