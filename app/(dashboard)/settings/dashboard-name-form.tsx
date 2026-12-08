"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Save, Check, AlertCircle } from "lucide-react";

export function DashboardNameForm({ initialName }: { initialName: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const trimmed = name.trim();
    if (!trimmed) {
      setStatus("error");
      setError("Name cannot be empty");
      return;
    }
    setSaving(true);
    setStatus("idle");
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setName(data.name);
      setStatus("saved");
      router.refresh();
      setTimeout(() => setStatus("idle"), 2500);
    } catch (e) {
      setStatus("error");
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="text-xs text-[var(--foreground-muted)]">Dashboard name</span>
        <div className="flex items-center gap-2 mt-1">
          <input
            type="text"
            value={name}
            maxLength={48}
            onChange={(e) => {
              setName(e.target.value);
              setStatus("idle");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
            }}
            placeholder="d4rknetwork"
            className="flex-1 px-3 py-1.5 text-sm rounded-lg bg-white/5 border border-[var(--border)] focus:outline-none focus:border-indigo-500/50 text-[var(--foreground)]"
          />
          <button
            onClick={save}
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/25 transition-colors disabled:opacity-50"
          >
            {status === "saved" ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            {saving ? "Saving…" : status === "saved" ? "Saved" : "Save"}
          </button>
        </div>
      </label>
      <p className="text-xs text-[var(--foreground-muted)]">
        Shown in the sidebar, browser title and overview header. 1–48 characters.
      </p>
      {status === "error" && error && (
        <div className="flex items-center gap-1.5 text-xs text-red-400">
          <AlertCircle className="w-3.5 h-3.5" />
          <span className="break-words">{error}</span>
        </div>
      )}
    </div>
  );
}
