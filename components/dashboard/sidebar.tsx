"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clsx } from "clsx";
import {
  LayoutDashboard, Users, Network, Shield, ShieldAlert, Wifi,
  Settings, Activity, Sun, Moon, Menu, X, HardDrive, Container, Lock, LogOut,
} from "lucide-react";
import { useTheme } from "@/components/theme-provider";

function LogoMark() {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/icon.png" alt="" className="logo-mark w-full h-full rounded-lg object-cover" />;
}

const nav = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/network", label: "Network", icon: Network },
  { href: "/firewall", label: "Firewall", icon: Shield },
  { href: "/adguard", label: "AdGuard", icon: ShieldAlert },
  { href: "/wifi", label: "WiFi", icon: Wifi },
  { href: "/vpn", label: "VPN", icon: Lock },
  { href: "/storage", label: "Storage", icon: HardDrive },
  { href: "/containers", label: "Containers", icon: Container },
  { href: "/logs", label: "Activity", icon: Activity },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar({
  routerName,
  routerAddress,
  authEnabled = true,
}: {
  routerName: string;
  routerAddress: string;
  authEnabled?: boolean;
}) {
  const path = usePathname();
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  };

  const AddressPill = () => (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--nav-hover)] px-2.5 py-1 text-[10px] font-mono text-[var(--foreground-muted)]"
      title="Router address (ROUTER_URL)"
    >
      <span className={clsx("w-1.5 h-1.5 rounded-full", routerAddress ? "bg-emerald-400/90" : "bg-amber-400/90")} />
      {routerAddress || "not configured"}
    </span>
  );

  // Warm the RSC payload for every page after first paint so navigation feels
  // instant ("preload the next slides" behaviour). Staggered to avoid a burst.
  useEffect(() => {
    const hrefs = nav.map((n) => n.href);
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      if (i >= hrefs.length) return;
      const href = hrefs[i++];
      if (href !== path) router.prefetch(href);
      timer = setTimeout(step, 700);
    };
    timer = setTimeout(step, 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const NavLinks = ({ onClick }: { onClick?: () => void }) => (
    <>
      {nav.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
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
        <div className="flex items-center gap-2">
          <button
            onClick={toggle}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
            aria-label="Toggle theme"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setOpen(true)}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Mobile drawer overlay */}
      {open && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/50"
          onClick={() => setOpen(false)}
        />
      )}

      {/* Mobile drawer */}
      <div className={clsx(
        "md:hidden fixed top-0 right-0 h-full w-64 z-50 flex flex-col border-l border-[var(--border)] bg-[var(--surface)] transition-transform duration-200",
        open ? "translate-x-0" : "translate-x-full"
      )}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <Link href="/" onClick={() => setOpen(false)} className="flex items-center gap-2.5">
            <div className="w-7 h-7 shrink-0 flex items-center justify-center">
              <LogoMark />
            </div>
            <div>
              <div className="text-sm font-semibold text-[var(--foreground)]">{routerName}</div>
            </div>
          </Link>
          <button
            onClick={() => setOpen(false)}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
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

      {/* Desktop sidebar */}
      <aside className="hidden md:flex fixed left-0 top-0 h-screen w-56 flex-col border-r border-[var(--border)] bg-[var(--surface)]">
        <Link href="/" className="flex items-center gap-2.5 px-5 py-5 border-b border-[var(--border)] hover:bg-[var(--nav-hover)] transition-colors">
          <div className="w-7 h-7 shrink-0 flex items-center justify-center">
            <LogoMark />
          </div>
          <div>
            <div className="text-sm font-semibold text-[var(--foreground)]">{routerName}</div>
          </div>
        </Link>

        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
          <NavLinks />
        </nav>

        <div className="px-5 py-4 border-t border-[var(--border)] flex items-center justify-between gap-2">
          <AddressPill />
          <div className="flex items-center gap-1">
            <button
              onClick={toggle}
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