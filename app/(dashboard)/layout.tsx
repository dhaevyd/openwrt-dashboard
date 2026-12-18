import { getPlatform } from "@/lib/platform";
import { Sidebar } from "@/components/dashboard/sidebar";
import { getDashboardSettings } from "@/lib/settings";
import { routerHost } from "@/lib/vpn-agent";
import { authEnabled } from "@/lib/auth";
import { warmRouterCache } from "@/lib/router";
import { warmVpnCache } from "@/lib/vpn-cache";
import { PasswordPromptProvider } from "@/components/dashboard/password-prompt";
import { UiFeedbackProvider } from "@/components/dashboard/ui-feedback";
import { CommandPalette } from "@/components/dashboard/command-palette";
import { LiveStatusBar } from "@/components/dashboard/live-status-bar";

// Dashboard shows live router/agent state; never prerender at build time.
export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  warmRouterCache();
  warmVpnCache();
  const [{ name }, platform] = await Promise.all([getDashboardSettings(), getPlatform()]);
  return (
    <UiFeedbackProvider>
    <PasswordPromptProvider>
    <CommandPalette />
    <div className="flex min-h-screen">
      <Sidebar routerName={name} routerAddress={routerHost()} platform={platform} authEnabled={authEnabled()} />
      <main className="flex-1 md:ml-[var(--sidebar-w,14rem)] transition-[margin] duration-200 min-h-screen pt-14 md:pt-0 overflow-x-hidden min-w-0">
        <LiveStatusBar platform={platform} />
        <div className="w-full max-w-6xl mx-auto px-5 md:px-8 py-6 md:py-8">{children}</div>
      </main>
    </div>
    </PasswordPromptProvider>
    </UiFeedbackProvider>
  );
}
