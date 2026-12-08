import { getStorage } from "@/lib/storage";
import { StorageClient } from "./storage-client";

export const dynamic = "force-dynamic";

export default async function StoragePage() {
  const data = await getStorage();
  return <StorageClient initial={data} />;
}
