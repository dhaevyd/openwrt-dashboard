import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import {
  FileError, checkDownload, cleanName, cleanPath, drives, listDir, makeEntry, openDownload, readText, remove, saveText, transfer, uploadChunk,
} from "@/lib/files";
import { log } from "@/lib/logger";
import { UNLOCK_COOKIE, UNLOCK_SECONDS, lock, secondsLeft, unlock } from "@/lib/unlock";

export const dynamic = "force-dynamic";

const MAX_CHUNK = 2 * 1024 * 1024;
// Raster formats only: SVG and HTML could run script if shown inline.
const IMAGES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

const isUnlocked = (req: NextRequest) => secondsLeft(req.cookies.get(UNLOCK_COOKIE)?.value) > 0;

function fail(e: unknown) {
  const status = e instanceof FileError ? e.status : 500;
  const code = e instanceof FileError ? e.code : undefined;
  return NextResponse.json({ error: e instanceof Error ? e.message : String(e), code }, { status });
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const op = params.get("op") || "list";
  try {
    const target = cleanPath(params.get("path") || "/");
    const unlocked = isUnlocked(req);
    if (op === "list") {
      const [listing, mounted] = await Promise.all([listDir(target, unlocked), drives()]);
      const writable = mounted.some((d) => listing.path === d.path || listing.path.startsWith(`${d.path}/`));
      return NextResponse.json({ ...listing, drives: mounted, writable, unlockedFor: secondsLeft(req.cookies.get(UNLOCK_COOKIE)?.value) });
    }
    if (op === "read") return NextResponse.json({ content: await readText(target, unlocked) });
    if (op === "check") {
      await checkDownload(target, unlocked);
      return NextResponse.json({ ok: true });
    }

    const { child, name } = await openDownload(target, unlocked);
    const image = op === "image" ? IMAGES[name.split(".").pop()!.toLowerCase()] : undefined;
    log.info("file download", { path: target, unlocked });
    child.stderr.resume();
    req.signal.addEventListener("abort", () => child.kill());
    // Break the stream on failure so a cut-off download is not mistaken for a whole one.
    child.on("close", (code) => { if (code) child.stdout.destroy(new Error(`download failed (${code})`)); });
    return new Response(Readable.toWeb(child.stdout) as ReadableStream, {
      headers: {
        "Content-Type": image || "application/octet-stream",
        "Content-Disposition": `${image ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    // A JSON content type forces a preflight, so other sites cannot post here.
    if (!req.headers.get("content-type")?.startsWith("application/json")) throw new FileError("Expected JSON", 415);
    const body = await req.json();
    const token = req.cookies.get(UNLOCK_COOKIE)?.value;
    const cookie = {
      httpOnly: true, sameSite: "strict" as const, path: "/api/files",
      secure: process.env.DASHBOARD_COOKIE_SECURE === "true" || req.headers.get("x-forwarded-proto") === "https",
    };
    if (body.op === "unlock") {
      const result = await unlock(String(body.password ?? ""));
      if ("error" in result) {
        log.warn("files unlock refused", { status: result.status });
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      log.info("files unlocked", { seconds: UNLOCK_SECONDS });
      const res = NextResponse.json({ ok: true, unlockedFor: UNLOCK_SECONDS });
      res.cookies.set(UNLOCK_COOKIE, result.token, { ...cookie, maxAge: UNLOCK_SECONDS });
      return res;
    }
    if (body.op === "lock") {
      lock(token);
      log.info("files locked");
      const res = NextResponse.json({ ok: true });
      res.cookies.set(UNLOCK_COOKIE, "", { ...cookie, maxAge: 0 });
      return res;
    }
    const unlocked = isUnlocked(req);
    const target = cleanPath(body.path);
    switch (body.op) {
      case "mkdir": await makeEntry(target, "dir", unlocked); break;
      case "touch": await makeEntry(target, "file", unlocked); break;
      case "delete": await remove(target, unlocked); break;
      case "save": await saveText(target, String(body.content ?? ""), unlocked); break;
      case "move":
      case "copy": {
        const to = cleanPath(body.to);
        cleanName(to.split("/").pop());
        await transfer(target, to, body.op, unlocked);
        break;
      }
      default: throw new FileError("Unknown operation");
    }
    log.info(`file ${body.op}`, { path: target, to: body.to, unlocked });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

export async function PUT(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  try {
    const target = cleanPath(params.get("path"));
    cleanName(target.split("/").pop());
    const chunk = Buffer.from(await req.arrayBuffer());
    if (chunk.length > MAX_CHUNK) throw new FileError("Chunk too large", 413);
    const offset = Number(params.get("offset"));
    const total = Number(params.get("total"));
    await uploadChunk(target, params.get("id") || "", offset, total, chunk, params.get("overwrite") === "1", isUnlocked(req));
    if (offset + chunk.length === total) log.info("file upload", { path: target, size: total });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
