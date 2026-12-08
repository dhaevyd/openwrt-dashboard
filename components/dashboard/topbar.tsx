"use client";
import { Sun, Moon } from "lucide-react";
import { useTheme } from "@/components/theme-provider";

export function Topbar() {
  const { theme, toggle } = useTheme();
  return (
    <div className="h-12 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-end px-8 gap-3">
      <button
        onClick={toggle}
        className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-white/5 transition-colors"
        aria-label="Toggle theme"
      >
        {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>
    </div>
  );
}
