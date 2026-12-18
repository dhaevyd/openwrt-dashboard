import { ubus, adguard } from "@/lib/router";
import { getPlatform } from "@/lib/platform";
import { UnifiLogsView } from "../unifi-views";
import { LogsView } from "./logs-view";

export default async function LogsPage() {
  if ((await getPlatform()) === "unifi") return <UnifiLogsView />;
  const [querylog, processResult, conntrackResult, syslogResult] = await Promise.all([
    adguard("/control/querylog?limit=200"),
    ubus("luci", "getProcessList", {}).catch(() => null),
    ubus("luci", "getConntrackList", {}).catch(() => null),
    ubus("file", "read", { path: "/var/log/messages" })
      .catch(() => ubus("system", "log", { lines: 200 }).catch(() => null)),
  ]);

  const queries = querylog?.data ?? [];
  const processes = processResult?.result ?? [];
  const connections = conntrackResult?.result ?? [];

  const rawSyslog: string =
    syslogResult?.data ?? syslogResult?.log ?? "";
  const syslog: string[] = rawSyslog
    .split("\n")
    .filter(Boolean)
    .reverse()
    .slice(0, 200);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Activity</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">DNS queries, processes, active connections and system log</p>
      </div>
      <LogsView queries={queries} processes={processes} connections={connections} syslog={syslog} />
    </div>
  );
}
