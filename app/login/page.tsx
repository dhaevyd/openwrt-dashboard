import { redirect } from "next/navigation";
import { authEnabled } from "@/lib/auth";
import { getDashboardSettings } from "@/lib/settings";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  if (!authEnabled()) redirect("/");
  const { next } = await searchParams;
  const { name } = await getDashboardSettings();
  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-[var(--background)]">
      <div className="w-full max-w-sm">
        <LoginForm routerName={name} next={next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/"} />
      </div>
    </div>
  );
}