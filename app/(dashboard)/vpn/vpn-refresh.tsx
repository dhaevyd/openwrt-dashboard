"use client";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

export function VpnRefresh() {
  const router = useRouter();
  return (
    <button
      onClick={() => router.refresh()}
      className="text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors"
      title="Refresh"
    >
      <RefreshCw className="w-4 h-4" />
    </button>
  );
}
