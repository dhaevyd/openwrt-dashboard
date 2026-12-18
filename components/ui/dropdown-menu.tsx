"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEscape } from "@/lib/use-escape";

type Align = "left" | "right";

export function DropdownMenu({
  open,
  onOpenChange,
  trigger,
  children,
  align = "right",
  minWidth = 176,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: React.ReactNode;
  children: React.ReactNode;
  align?: Align;
  minWidth?: number;
}) {
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; placeAbove: boolean } | null>(null);

  const updatePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = Math.max(menuRef.current?.offsetWidth ?? 0, minWidth);
    const menuHeight = menuRef.current?.offsetHeight ?? 200;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < Math.min(menuHeight + 16, 220) && rect.top > spaceBelow;

    let left = align === "right" ? rect.right - menuWidth : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));

    const top = placeAbove ? Math.max(8, rect.top - 6) : Math.min(window.innerHeight - 8, rect.bottom + 6);
    setPos({ top, left, placeAbove });
  }, [align, minWidth]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePos();
    const raf = requestAnimationFrame(updatePos);
    return () => cancelAnimationFrame(raf);
  }, [open, updatePos]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      onOpenChange(false);
    };
    const onScrollOrResize = () => updatePos();
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open, onOpenChange, updatePos]);

  useEscape(open, () => onOpenChange(false));

  return (
    <div ref={triggerRef} className="relative inline-flex">
      {trigger}
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: "fixed",
              top: pos ? `${pos.top}px` : "-9999px",
              left: pos ? `${pos.left}px` : "-9999px",
              minWidth: `${minWidth}px`,
              transform: pos?.placeAbove ? "translateY(-100%)" : undefined,
            }}
            className="z-[90] max-h-64 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md shadow-2xl ring-1 ring-black/10 p-1 text-[var(--foreground)]"
          >
            {children}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function DropdownItem({
  onClick,
  children,
  tone = "default",
  disabled = false,
}: {
  onClick: () => void;
  children: React.ReactNode;
  tone?: "default" | "warning" | "danger";
  disabled?: boolean;
}) {
  const toneCls =
    tone === "danger"
      ? "text-red-400 hover:bg-red-500/12"
      : tone === "warning"
        ? "text-amber-400 hover:bg-amber-500/12"
        : "text-[var(--foreground)] hover:bg-[var(--nav-hover)]";

  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors text-left whitespace-nowrap disabled:opacity-40 ${toneCls}`}
    >
      {children}
    </button>
  );
}
