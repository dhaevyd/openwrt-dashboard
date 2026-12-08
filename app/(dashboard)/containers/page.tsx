import { ubus } from "@/lib/router";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Container as ContainerIcon, Cpu, Layers } from "lucide-react";
import { ContainersClient, type Container } from "./containers-client";

type LxcFeatures = {
  machine?: string;
  seccomp?: boolean;
  cgroup?: string[];
  namespaces?: string[];
};

async function loadContainers(): Promise<{ list: Container[]; error: string | null }> {
  // rpcd-mod-lxc `lxc list` replies with { "<name>": "<state>" } but errors when
  // there is no /var/lib/lxc yet — treat that as "no containers".
  try {
    const raw = await ubus("lxc", "list", {});
    const list: Container[] = Object.entries((raw ?? {}) as Record<string, unknown>).map(
      ([name, state]) => ({ name, state: typeof state === "string" ? state : String(state) })
    );
    list.sort((a, b) => a.name.localeCompare(b.name));
    return { list, error: null };
  } catch (e) {
    const msg = String(e);
    if (/Unknown error|-1|Not found|No data/i.test(msg)) return { list: [], error: null };
    return { list: [], error: msg };
  }
}

export default async function ContainersPage() {
  const [{ list, error }, features] = await Promise.all([
    loadContainers(),
    ubus("container", "get_features", {}).catch(() => null) as Promise<LxcFeatures | null>,
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Containers</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">LXC container management</p>
      </div>

      {error && (
        <Card>
          <p className="text-sm text-red-300 break-words">{error}</p>
        </Card>
      )}

      <ContainersClient containers={list} />

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--foreground-muted)]" />
            <CardTitle>Runtime</CardTitle>
          </div>
        </CardHeader>
        {features ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-[var(--foreground-muted)] mb-0.5">Architecture</p>
              <p className="font-mono text-xs">{features.machine ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs text-[var(--foreground-muted)] mb-0.5">Seccomp</p>
              <p className="font-mono text-xs">{features.seccomp ? "enabled" : "disabled"}</p>
            </div>
            <div>
              <p className="text-xs text-[var(--foreground-muted)] mb-0.5">Cgroups</p>
              <p className="font-mono text-xs break-words">{features.cgroup?.join(", ") || "—"}</p>
            </div>
            <div>
              <p className="text-xs text-[var(--foreground-muted)] mb-0.5">Namespaces</p>
              <p className="font-mono text-xs break-words">{features.namespaces?.join(", ") || "—"}</p>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2 text-sm text-[var(--foreground-muted)]">
            <Layers className="w-4 h-4 mt-0.5 shrink-0" />
            <p>
              LXC runtime is not fully installed on the router. Install{" "}
              <span className="font-mono text-indigo-300">lxc</span> userspace + templates to enable
              container creation and control.
            </p>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-start gap-2 text-xs text-[var(--foreground-muted)]">
          <ContainerIcon className="w-4 h-4 mt-0.5 shrink-0" />
          <p>
            Container create/destroy/start/stop go through the router&apos;s{" "}
            <span className="font-mono text-indigo-300">lxc</span> ubus object (rpcd-mod-lxc). Creating
            a container needs a template present under{" "}
            <span className="font-mono text-indigo-300">/usr/share/lxc/templates</span>.
          </p>
        </div>
      </Card>
    </div>
  );
}
