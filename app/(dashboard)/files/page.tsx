import { getPlatform } from "@/lib/platform";
import { FilesManager } from "./files-manager";

export const dynamic = "force-dynamic";

export default async function FilesPage() {
  if ((await getPlatform()) !== "openwrt") return <p className="text-sm text-[var(--foreground-muted)]">Files are not available on UniFi.</p>;
  return <FilesManager />;
}
