"use client";

import { useState } from "react";
import { Settings, Shield, Layers, Package, Smartphone } from "lucide-react";

type TabId = "general" | "security" | "mobile" | "services" | "packages";

export function SettingsTabs({
  serviceCount,
  packageCount,
  mobileDeviceCount = 0,
  general,
  security,
  mobile,
  services,
  packages,
}: {
  serviceCount: number;
  packageCount: number;
  mobileDeviceCount?: number;
  general: React.ReactNode;
  security: React.ReactNode;
  mobile: React.ReactNode;
  services: React.ReactNode;
  packages: React.ReactNode;
}) {
  const [tab, setTab] = useState<TabId>("general");

  const tabs: { id: TabId; label: string; count?: number; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: "general", label: "General", icon: Settings },
    { id: "security", label: "Security", icon: Shield },
    { id: "mobile", label: "Mobile App", count: mobileDeviceCount > 0 ? mobileDeviceCount : undefined, icon: Smartphone },
    { id: "services", label: "Services", count: serviceCount, icon: Layers },
    ...(packageCount > 0 ? [{ id: "packages" as TabId, label: "Packages", count: packageCount, icon: Package }] : []),
  ];

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Settings sections"
        className="flex items-center gap-1 p-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] w-full sm:w-fit max-w-full overflow-x-auto"
      >
        {tabs.map(({ id, label, count, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? "bg-blue-500/15 text-[var(--nav-active-text)] shadow-sm"
                  : "text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
              {count !== undefined && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    active ? "bg-blue-500/20" : "bg-[var(--nav-hover)]"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {tab === "general" && <div className="space-y-4">{general}</div>}
      {tab === "security" && <div className="space-y-4">{security}</div>}
      {tab === "mobile" && <div className="space-y-4">{mobile}</div>}
      {tab === "services" && <div className="space-y-4">{services}</div>}
      {tab === "packages" && <div className="space-y-4">{packages}</div>}
    </div>
  );
}
