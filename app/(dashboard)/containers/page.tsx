import { Card } from "@/components/ui/card";
import { Container } from "lucide-react";

export default function ContainersPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Containers</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">LXC container management</p>
      </div>
      <Card>
        <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
          <Container className="w-8 h-8 text-[var(--foreground-muted)]" />
          <p className="text-sm font-medium">Container management coming soon</p>
          <p className="text-xs text-[var(--foreground-muted)] max-w-sm">
            Container support is enabled on the router. This section will list and manage LXC
            containers once the dashboard integration is complete.
          </p>
        </div>
      </Card>
    </div>
  );
}
