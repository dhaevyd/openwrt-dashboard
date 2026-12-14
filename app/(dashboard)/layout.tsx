import { getPlatform } from "@/lib/platform";
import { Sidebar } from "@/components/dashboard/sidebar";
import { getDashboardSettings } from "@/lib/settings";
import { routerHost } from "@/lib/vpn-agent";
import { authEnabled } from "@/lib/auth";
import { PasswordPromptProvider } from "@/components/dashboard/password-prompt";

// Dashboard shows live router/agent state; never prerender at build time.
export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { name } = await getDashboardSettings();
  return (
    <PasswordPromptProvider>
    <div className="flex min-h-screen">
      <Sidebar routerName={name} routerAddress={routerHost()} platform={await getPlatform()} authEnabled={authEnabled()} />
      <main className="flex-1 md:ml-56 min-h-screen pt-14 md:pt-0 overflow-x-hidden min-w-0">
        <div className="w-full max-w-6xl mx-auto px-5 md:px-8 py-6 md:py-8">{children}</div>
      </main>
    </div>
    </PasswordPromptProvider>
  );
}
