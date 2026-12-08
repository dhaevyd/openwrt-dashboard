"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Server, Pencil, X, Check } from "lucide-react";

interface DhcpPool {
  configId: string;
  interface: string;
  start: string;
  limit: string;
  leasetime: string;
  ignore?: string;
}

interface EditState {
  start: string;
  limit: string;
  leasetime: string;
}

async function savePool(configId: string, values: EditState) {
  const res = await fetch("/api/router/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "dhcp_pool_save",
      params: { section: configId, ...values },
    }),
  });
  if (!res.ok) throw new Error("Save failed");
}

export function DhcpConfig({ pools }: { pools: DhcpPool[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<EditState>({ start: "", limit: "", leasetime: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localPools, setLocalPools] = useState(pools);

  function startEdit(pool: DhcpPool) {
    setEditing(pool.configId);
    setForm({ start: pool.start, limit: pool.limit, leasetime: pool.leasetime });
    setError(null);
  }

  function cancelEdit() {
    setEditing(null);
    setError(null);
  }

  async function handleSave(configId: string) {
    setSaving(true);
    setError(null);
    try {
      await savePool(configId, form);
      setLocalPools((prev) =>
        prev.map((p) => (p.configId === configId ? { ...p, ...form } : p))
      );
      setEditing(null);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>DHCP Server</CardTitle>
        <Server className="w-4 h-4 text-[var(--foreground-muted)]" />
      </CardHeader>

      <div className="space-y-3">
        {localPools.length === 0 && (
          <p className="text-sm text-[var(--foreground-muted)]">No DHCP pools configured.</p>
        )}
        {localPools.map((pool) => {
          const isIgnored = pool.ignore === "1" || pool.ignore === "true";
          const isEditing = editing === pool.configId;

          return (
            <div
              key={pool.configId}
              className="rounded-lg border border-[var(--border)] bg-[var(--background)] overflow-hidden"
            >
              {/* Header row */}
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--border)]">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold font-mono text-[var(--foreground)]">
                    {pool.interface}
                  </span>
                  <Badge variant={isIgnored ? "danger" : "success"}>
                    {isIgnored ? "Ignored" : "Active"}
                  </Badge>
                </div>
                {!isEditing ? (
                  <button
                    onClick={() => startEdit(pool)}
                    className="flex items-center gap-1.5 text-xs text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors px-2 py-1 rounded-md hover:bg-[var(--surface)]"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleSave(pool.configId)}
                      disabled={saving}
                      className="flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 transition-colors px-2 py-1 rounded-md hover:bg-[var(--surface)] disabled:opacity-50"
                    >
                      <Check className="w-3 h-3" />
                      {saving ? "Saving…" : "Save"}
                    </button>
                    <button
                      onClick={cancelEdit}
                      disabled={saving}
                      className="flex items-center gap-1 text-xs text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors px-2 py-1 rounded-md hover:bg-[var(--surface)]"
                    >
                      <X className="w-3 h-3" />
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {/* Fields */}
              <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field
                  label="Pool Start"
                  value={pool.start}
                  editing={isEditing}
                  inputType="number"
                  formValue={form.start}
                  onChange={(v) => setForm((f) => ({ ...f, start: v }))}
                />
                <Field
                  label="Pool Size"
                  value={pool.limit}
                  editing={isEditing}
                  inputType="number"
                  formValue={form.limit}
                  onChange={(v) => setForm((f) => ({ ...f, limit: v }))}
                />
                <Field
                  label="Lease Time"
                  value={pool.leasetime}
                  editing={isEditing}
                  inputType="text"
                  formValue={form.leasetime}
                  onChange={(v) => setForm((f) => ({ ...f, leasetime: v }))}
                />
              </div>

              {error && isEditing && (
                <p className="px-4 pb-3 text-xs text-red-400">{error}</p>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Field({
  label,
  value,
  editing,
  inputType,
  formValue,
  onChange,
}: {
  label: string;
  value: string;
  editing: boolean;
  inputType: "text" | "number";
  formValue: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <p className="text-xs text-[var(--foreground-muted)] mb-1">{label}</p>
      {editing ? (
        <input
          type={inputType}
          value={formValue}
          onChange={(e) => onChange(e.target.value)}
          className="w-full text-sm font-mono bg-[var(--surface)] border border-[var(--border)] rounded-md px-2 py-1 text-[var(--foreground)] focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      ) : (
        <p className="text-sm font-mono text-[var(--foreground)]">{value || "—"}</p>
      )}
    </div>
  );
}
