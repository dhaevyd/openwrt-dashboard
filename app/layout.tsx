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
  maximumScale: 1,
  userScalable: false,
};

// iOS Safari ignores user-scalable=no for pinches, so block the gesture itself.
const noPinchScript = `document.addEventListener("gesturestart",function(e){e.preventDefault()},{passive:false});`;

// Runs before first paint: saved choice → device preference → dark.
const themeScript = `(function(){try{var t=localStorage.getItem("theme");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"}document.documentElement.setAttribute("data-theme",t)}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: noPinchScript }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}