import { Sidebar } from "@/components/dashboard/sidebar";
import { getDashboardSettings } from "@/lib/settings";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { name } = await getDashboardSettings();
  return (
    <div className="flex min-h-screen">
      <Sidebar routerName={name} />
      <main className="flex-1 md:ml-56 min-h-screen pt-14 md:pt-0 overflow-x-hidden min-w-0">
        <div className="w-full max-w-6xl mx-auto px-4 md:px-8 py-6 md:py-8">{children}</div>
      </main>
    </div>
  );
}
