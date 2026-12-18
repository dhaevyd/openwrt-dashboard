"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Box, Play, Square, RotateCcw, Trash2, RefreshCw, Container as ContainerIcon } from "lucide-react";
import { useConfirm, useToast } from "@/components/dashboard/ui-feedback";

export type Container = {
  name: string;
  state: string | null;
  template?: string;
};

async function post(action: string, params: Record<string, unknown> = {}) {
  const res = await fetch("/api/router/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, params }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export function ContainersClient({ containers }: { containers: Container[] }) {
  const router = useRouter();
  const askConfirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(name: string, action: string, params: Record<string, unknown> = {}) {
    setBusy(name);
    setError(null);
    try {
      await post(action, { name, ...params });
      router.refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  }

  async function remove(name: string) {
    if (!(await askConfirm({
      title: `Delete container "${name}"?`,
      description: "This permanently destroys the container.",
      confirmLabel: "Delete",
      danger: true,
    }))) return;
    await run(name, "container_delete", {});
    toast.success(`Container "${name}" deleted`);
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      {containers.length === 0 ? (
        <Card>
          <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <ContainerIcon className="w-8 h-8 text-[var(--foreground-muted)]" />
            <p className="text-sm font-medium">No containers</p>
            <p className="text-xs text-[var(--foreground-muted)] max-w-sm">
              LXC runtime is present but no containers exist yet. Create containers on the router via{" "}
              <span className="font-mono text-indigo-300">lxc-create</span>.
            </p>
          </div>
        </Card>
      ) : (
        <Card className="p-0 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
            <span className="text-xs text-[var(--foreground-muted)] uppercase tracking-wider">
              {containers.length} container{containers.length === 1 ? "" : "s"}
            </span>
            <button
              onClick={() => router.refresh()}
              className="flex items-center gap-1.5 text-xs text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className="text-left text-xs text-[var(--foreground-muted)] font-medium px-4 py-2">Name</th>
                  <th className="text-left text-xs text-[var(--foreground-muted)] font-medium px-4 py-2">State</th>
                  <th className="text-left text-xs text-[var(--foreground-muted)] font-medium px-4 py-2 hidden sm:table-cell">Template</th>
                  <th className="text-right text-xs text-[var(--foreground-muted)] font-medium px-4 py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {containers.map((c) => (
                  <ContainerRow
                    key={c.name}
                    container={c}
                    busy={busy === c.name}
                    onStart={() => run(c.name, "container_start", { spawn: true })}
                    onStop={() => run(c.name, "container_stop", { timeout: 30 })}
                    onRestart={() => run(c.name, "container_restart", { timeout: 30 })}
                    onDelete={() => remove(c.name)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function ContainerRow({
  container: c,
  busy,
  onStart,
  onStop,
  onRestart,
  onDelete,
}: {
  container: Container;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onDelete: () => void;
}) {
  const state = (c.state ?? "unknown").toLowerCase();
  const running = state === "running";
  const variant = running ? "success" : state === "stopped" || state === "unknown" ? "muted" : "warning";

  return (
    <tr className={busy ? "opacity-50" : "hover:bg-white/[0.02]"}>
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Box className="w-3.5 h-3.5 text-[var(--foreground-muted)]" />
          <span className="font-mono text-xs text-indigo-300">{c.name}</span>
        </div>
      </td>
      <td className="px-4 py-2.5">
        <Badge variant={variant}>{c.state ?? "unknown"}</Badge>
      </td>
      <td className="px-4 py-2.5 hidden sm:table-cell text-xs text-[var(--foreground-muted)]">
        {c.template ?? "—"}
      </td>
      <td className="px-4 py-2.5">
        <div className="flex items-center justify-end gap-1">
          {running ? (
            <>
              <IconButton title="Stop" onClick={onStop} disabled={busy}><Square className="w-3.5 h-3.5" /></IconButton>
              <IconButton title="Restart" onClick={onRestart} disabled={busy}><RotateCcw className="w-3.5 h-3.5" /></IconButton>
            </>
          ) : (
            <IconButton title="Start" onClick={onStart} disabled={busy}><Play className="w-3.5 h-3.5" /></IconButton>
          )}
          <IconButton title="Delete" onClick={onDelete} disabled={busy} danger><Trash2 className="w-3.5 h-3.5" /></IconButton>
        </div>
      </td>
    </tr>
  );
}

function IconButton({
  children,
  onClick,
  disabled,
  title,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title: string;
  danger?: boolean;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`p-1.5 rounded-md transition-colors disabled:opacity-40 ${
        danger
          ? "text-[var(--foreground-muted)] hover:text-red-400 hover:bg-red-500/10"
          : "text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-white/5"
      }`}
    >
      {children}
    </button>
  );
}
