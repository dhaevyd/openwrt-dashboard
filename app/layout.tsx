import type { Metadata } from "next";
import { ThemeProvider } from "@/components/theme-provider";
import { getDashboardSettings } from "@/lib/settings";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { name } = await getDashboardSettings();
  return { title: name, description: "Router Dashboard" };
}

export const viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
