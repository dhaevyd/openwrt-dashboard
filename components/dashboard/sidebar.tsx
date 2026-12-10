"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import clsx from "clsx";
import {
  LayoutDashboard,
  Users,
  Network,
  Shield,
  ShieldAlert,
  Wifi,
  Settings,
  Activity,
  Stethoscope,
  Sun,
  Moon,
  Menu,
  X,
  HardDrive,
  Container,
  Lock,
  LogOut,
} from "lucide-react";

interface SidebarProps {
  routerName: string;
  routerAddress: string;
  authEnabled: boolean;
}

// Sidebar navigation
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
    ],
  },
  {
    label: "SYSTEM",
    items: [
      { href: "/logs", label: "Activity", icon: Activity },
      { href: "/diagnostics", label: "Diagnostics", icon: Stethoscope },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function Sidebar({
  routerName,
  routerAddress,
  authEnabled,
}: SidebarProps) {
  const path = usePathname();
  const router = useRouter();

  const [mobileOpen, setMobileOpen] = useState(false);

  // Prefetch navigation routes
  useEffect(() => {
    const hrefs = navGroups.flatMap((group) =>
      group.items.map((item) => item.href)
    );

    let index = 0;
    let interval: ReturnType<typeof setTimeout>;

    const prefetchNext = () => {
      if (index >= hrefs.length) return;

      router.prefetch(hrefs[index]);
      index += 1;

      interval = setTimeout(prefetchNext, 700);
    };

    const timeout = setTimeout(prefetchNext, 1500);

    return () => {
      clearTimeout(timeout);
      clearTimeout(interval);
    };
  }, [router]);

  const NavLinks = ({ onClick }: { onClick?: () => void }) => (
    <>
      {navGroups.map((group) => (
        <div key={group.label} className="mb-4 last:mb-0">
          <div className="px-3 pt-3 pb-2 text-[10px] font-semibold tracking-widest text-[var(--foreground-muted)] opacity-60">
            {group.label}
          </div>

          <div className="space-y-0.5">
            {group.items.map(({ href, label, icon: Icon }) => {
              const active =
                href === "/" ? path === "/" : path.startsWith(href);

              return (
                <Link
                  key={href}
                  href={href}
                  onClick={onClick}
                  className={clsx(
                    "flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors",
                    active
                      ? "bg-indigo-500/15 text-[var(--nav-active-text)] font-medium"
                      : "text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)]"
                  )}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {label}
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
      {/* Mobile menu button */}
      <button
        onClick={() => setMobileOpen(!mobileOpen)}
        className="fixed top-4 left-4 z-50 rounded-lg p-2 bg-[var(--card)] border border-[var(--border)] lg:hidden"
        aria-label="Toggle navigation"
      >
        {mobileOpen ? (
          <X className="w-5 h-5" />
        ) : (
          <Menu className="w-5 h-5" />
        )}
      </button>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={clsx(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-[var(--border)] bg-[var(--card)] transition-transform duration-200 lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        {/* Header */}
        <div className="flex min-h-16 items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div className="min-w-0">
            <Link
              href="/"
              className="block truncate text-lg font-bold tracking-tight text-[var(--foreground)]"
              onClick={() => setMobileOpen(false)}
            >
              {routerName || "OpenWrt Dashboard"}
            </Link>

            <div className="mt-0.5 truncate text-xs text-[var(--foreground-muted)]">
              {routerAddress}
            </div>
          </div>

          <button
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-2 hover:bg-[var(--nav-hover)] lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <NavLinks onClick={() => setMobileOpen(false)} />
        </nav>

        {/* Footer */}
        <div className="border-t border-[var(--border)] p-3">
          <div className="mb-2 px-2 text-xs text-[var(--foreground-muted)]">
            {authEnabled ? "Authentication enabled" : "Authentication disabled"}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                document.documentElement.classList.toggle("dark");
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm text-[var(--foreground-muted)] hover:bg-[var(--nav-hover)] hover:text-[var(--foreground)]"
            >
              <Sun className="h-4 w-4" />
              <Moon className="h-4 w-4" />
              Theme
            </button>

            <button
              onClick={() => router.push("/")}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm text-[var(--foreground-muted)] hover:bg-[var(--nav-hover)] hover:text-[var(--foreground)]"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
