"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clsx } from "clsx";
import {
  ChevronRight, ClipboardPaste, Copy, Download, File, FileArchive, FileImage, FilePlus, FileText, Folder, FolderPlus,
  HardDrive, LayoutGrid, List, Loader2, Lock, Pencil, RefreshCw, Router, Scissors, Search, Trash2, Unlock, Upload, X,
} from "lucide-react";

type Entry = { name: string; dir: boolean; link: boolean; size: number; mode: string; modified: string };
type Listing = { path: string; entries: Entry[]; truncated: boolean; drives: { path: string; device: string; fs: string }[]; writable: boolean; unlockedFor: number };
type Dialog =
  | { kind: "name"; title: string; value: string; submit: (name: string) => void }
  | { kind: "confirm"; title: string; body: string; action: string; submit: () => void }
  | { kind: "edit"; path: string; content: string; original: string }
  | { kind: "image"; path: string }
  | { kind: "unlock"; error: string }
  | null;
type SortKey = "name" | "size";

const CHUNK = 1024 * 1024;
const join = (dir: string, name: string) => `${dir === "/" ? "" : dir}/${name}`;
const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const url = (op: string, path: string) => `/api/files?op=${op}&path=${encodeURIComponent(path)}`;
const isImage = (n: string) => /\.(png|jpe?g|gif|webp)$/i.test(n);

function fmtSize(n: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${i ? n.toFixed(1) : n} ${units[i]}`;
}

function EntryIcon({ entry, className }: { entry: Entry; className?: string }) {
  if (entry.dir) return <Folder className={clsx(className, "text-[var(--accent)] fill-[var(--accent)]/20")} />;
  const Icon = isImage(entry.name) ? FileImage
    : /\.(zip|tar|gz|tgz|xz|zst|7z|rar|ipk|apk)$/i.test(entry.name) ? FileArchive
    : /\.(txt|md|log|conf|json|ya?ml|sh|lua|ini|csv|js|ts|py)$/i.test(entry.name) ? FileText : File;
  return <Icon className={clsx(className, "text-[var(--foreground-muted)]")} />;
}

class ApiError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function check(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, data.code);
  return data;
}

const action = (body: Record<string, unknown>) =>
  fetch("/api/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(check);

function ToolButton({ icon: Icon, label, onClick, disabled, danger }: {
  icon: typeof File; label: string; onClick: () => void; disabled?: boolean; danger?: boolean;
}) {
  return (
    <button onClick={onClick} disabled={disabled} title={label} aria-label={label}
      className={clsx("h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium border border-[var(--border)] transition-colors hover:bg-white/5 disabled:opacity-35 disabled:pointer-events-none",
        danger && "text-[var(--danger)]")}>
      <Icon className="w-3.5 h-3.5" /><span className="hidden sm:inline">{label}</span>
    </button>
  );
}

export function FilesManager() {
  const [dir, setDir] = useState("/");
  const [data, setData] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [clip, setClip] = useState<{ mode: "copy" | "move"; paths: string[] } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [search, setSearch] = useState("");
  const [grid, setGrid] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "name", asc: true });
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const [unlockUntil, setUnlockUntil] = useState(0);
  const [now, setNow] = useState(0);
  const [refused, setRefused] = useState(false);
  const left = Math.max(0, Math.ceil((unlockUntil - now) / 1000));
  const unlocked = left > 0;

  const unlockFor = useCallback((seconds: number) => {
    setNow(Date.now());
    setUnlockUntil(seconds ? Date.now() + seconds * 1000 : 0);
  }, []);

  useEffect(() => {
    if (!unlockUntil) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= unlockUntil) {
        setUnlockUntil(0);
        setDialog((d) => (d?.kind === "edit" && d.content !== d.original ? d : null));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [unlockUntil]);

  // Shows a failure, and offers Unlock when it was a protected path.
  const report = useCallback((e: unknown, prefix = "") => {
    setError(prefix + (e as Error).message);
    setRefused((e as ApiError).code === "protected");
  }, []);
  const clearError = useCallback(() => { setError(""); setRefused(false); }, []);

  const load = useCallback(async (path: string) => {
    const ticket = ++latest.current;
    setLoading(true);
    try {
      const next: Listing = await fetch(url("list", path)).then(check);
      if (ticket !== latest.current) return;
      setData(next);
      setDir(next.path);
      setSelected(new Set());
      unlockFor(next.unlockedFor);
      clearError();
    } catch (e) {
      if (ticket === latest.current) report(e);
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [unlockFor, report, clearError]);

  useEffect(() => { load("/"); }, [load]);

  const open = (path: string) => { setSearch(""); load(path); };

  // Runs a change, then refreshes even on failure since part of it may have happened.
  const run = async (label: string, work: () => Promise<unknown>) => {
    setBusy(label);
    let failure: unknown;
    try { await work(); } catch (e) { failure = e; }
    setBusy("");
    await load(dir);
    if (failure) report(failure);
  };

  const entries = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.entries ?? [])
      .filter((e) => !term || e.name.toLowerCase().includes(term))
      .sort((a, b) =>
        Number(b.dir) - Number(a.dir) ||
        (sort.key === "size" ? a.size - b.size : a.name.localeCompare(b.name)) * (sort.asc ? 1 : -1));
  }, [data, search, sort]);

  const picked = entries.filter((e) => selected.has(e.name));
  const writable = !!data?.writable;

  const toggle = (name: string) => setSelected((s) => {
    const next = new Set(s);
    if (!next.delete(name)) next.add(name);
    return next;
  });

  const openEntry = async (entry: Entry) => {
    const path = join(dir, entry.name);
    if (entry.dir) return open(path);
    if (isImage(entry.name)) return setDialog({ kind: "image", path });
    setBusy("Opening");
    try {
      const { content } = await fetch(url("read", path)).then(check);
      setDialog({ kind: "edit", path, content, original: content });
      clearError();
    } catch (e) {
      report(e, `${entry.name}: `);
    }
    setBusy("");
  };

  // Checked first, so a refusal shows here and not as a broken download.
  const download = async (paths: string[]) => {
    for (const path of paths) {
      try {
        await fetch(url("check", path)).then(check);
      } catch (e) {
        report(e, `${baseName(path)}: `);
        setDialog(null);
        return;
      }
      const a = document.createElement("a");
      a.href = url("download", path);
      a.download = "";
      a.click();
      await new Promise((r) => setTimeout(r, 400));
    }
  };

  const submitUnlock = async (password: string) => {
    setBusy("Unlocking");
    try {
      const { unlockedFor } = await action({ op: "unlock", password });
      unlockFor(unlockedFor);
      setDialog(null);
      clearError();
      load(dir);
    } catch (e) {
      setDialog({ kind: "unlock", error: (e as Error).message });
    }
    setBusy("");
  };

  const lockNow = async () => {
    await action({ op: "lock" }).catch(() => {});
    unlockFor(0);
    setDialog(null);
    // The current folder may be one that needs the unlock.
    load(data?.drives.some((d) => dir === d.path) ? dir : "/");
  };

  const upload = (files: File[]) => run("Uploading", async () => {
    for (const file of files) {
      const overwrite = data?.entries.some((e) => e.name === file.name);
      if (overwrite && !window.confirm(`Replace ${file.name}?`)) continue;
      const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");
      let offset = 0;
      do {
        setBusy(`Uploading ${file.name} ${file.size ? Math.round((offset / file.size) * 100) : 0}%`);
        const part = file.slice(offset, offset + CHUNK);
        const query = new URLSearchParams({ path: join(dir, file.name), id, offset: String(offset), total: String(file.size), overwrite: overwrite ? "1" : "0" });
        await fetch(`/api/files?${query}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: part }).then(check);
        offset += part.size;
      } while (offset < file.size);
    }
  });

  const create = (op: "mkdir" | "touch") => setDialog({
    kind: "name", title: op === "mkdir" ? "New folder" : "New file", value: "",
    submit: (name) => run("Creating", () => action({ op, path: join(dir, name) })),
  });

  const rename = (entry: Entry) => setDialog({
    kind: "name", title: "Rename", value: entry.name,
    submit: (name) => { if (name !== entry.name) run("Renaming", () => action({ op: "move", path: join(dir, entry.name), to: join(dir, name) })); },
  });

  const remove = () => setDialog({
    kind: "confirm", action: "Delete",
    title: picked.length === 1 ? `Delete ${picked[0].name}?` : `Delete ${picked.length} items?`,
    body: "This removes them from the router for good, including everything inside folders.",
    submit: () => run("Deleting", async () => { for (const e of picked) await action({ op: "delete", path: join(dir, e.name) }); }),
  });

  const paste = () => {
    if (!clip) return;
    run(clip.mode === "copy" ? "Copying" : "Moving", async () => {
      for (const from of clip.paths) await action({ op: clip.mode, path: from, to: join(dir, baseName(from)) });
      if (clip.mode === "move") setClip(null);
    });
  };

  const onDrive = (path: string) => !!data?.drives.some((d) => path.startsWith(`${d.path}/`));
  const canSave = (path: string) => unlocked || onDrive(path);

  const save = async (d: Extract<Dialog, { kind: "edit" }>) => {
    if (!onDrive(d.path) && !window.confirm(`${d.path} is a router system file. A bad edit can take your network offline. Save it?`)) return;
    setBusy("Saving");
    try {
      await action({ op: "save", path: d.path, content: d.content });
      setDialog(null);
      load(dir);
    } catch (e) {
      window.alert((e as Error).message);
    }
    setBusy("");
  };

  const closeEditor = () => {
    if (dialog?.kind === "edit" && dialog.content !== dialog.original && !window.confirm("Discard your changes?")) return;
    setDialog(null);
  };

  const crumbs = dir.split("/").filter(Boolean);
  const places = [{ path: "/", label: "Router", sub: "system, read-only", icon: Router },
    ...(data?.drives ?? []).map((d) => ({ path: d.path, label: baseName(d.path), sub: `${d.fs} drive`, icon: HardDrive }))];
  const activePlace = places.filter((p) => p.path === "/" || dir === p.path || dir.startsWith(`${p.path}/`)).pop()?.path;
  const sortBy = (key: SortKey) => setSort((s) => ({ key, asc: s.key === key ? !s.asc : true }));
  const arrow = (key: SortKey) => (sort.key === key ? (sort.asc ? " ↑" : " ↓") : "");

  return (
    <div className="space-y-5"
      onDragOver={(e) => { if (writable && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); if (writable && !busy) upload(Array.from(e.dataTransfer.files)); }}>
      <div>
        <h1 className="text-2xl font-semibold">Files</h1>
        <p className="text-sm text-[var(--foreground-muted)] mt-0.5">Router storage and mounted drives</p>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-1">
        {places.map((p) => (
          <button key={p.path} onClick={() => open(p.path)}
            className={clsx("flex items-center gap-3 rounded-xl border px-4 py-3 bg-[var(--surface)] text-left shrink-0 transition-colors",
              activePlace === p.path ? "border-[var(--accent)]" : "border-[var(--border)] hover:bg-white/5")}>
            <p.icon className="w-5 h-5 text-[var(--accent)]" />
            <span><span className="block text-sm font-medium">{p.label}</span>
              <span className="block text-xs text-[var(--foreground-muted)]">{p.sub}</span></span>
          </button>
        ))}
      </div>

      <div className={clsx("rounded-xl border bg-[var(--surface)] overflow-hidden", dragging ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/40" : "border-[var(--border)]")}>
        <div className="p-3 border-b border-[var(--border)] space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <nav className="flex items-center gap-0.5 text-sm font-mono min-w-0 overflow-x-auto basis-full sm:basis-0 flex-1">
              <button onClick={() => open("/")} className="px-1.5 py-0.5 rounded hover:bg-white/5">/</button>
              {crumbs.map((c, i) => (
                <span key={i} className="flex items-center gap-0.5 shrink-0">
                  <ChevronRight className="w-3 h-3 text-[var(--foreground-muted)]" />
                  <button onClick={() => open("/" + crumbs.slice(0, i + 1).join("/"))} className="px-1.5 py-0.5 rounded hover:bg-white/5">{c}</button>
                </span>
              ))}
              {data && !writable && <span className="ml-2 inline-flex items-center gap-1 text-xs text-[var(--warning)] shrink-0"><Lock className="w-3 h-3" /> read-only</span>}
            </nav>
            <label className="flex items-center gap-2 h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)]">
              <Search className="w-3.5 h-3.5 text-[var(--foreground-muted)]" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter this folder" className="bg-transparent outline-none text-xs w-32" />
            </label>
            <ToolButton icon={grid ? List : LayoutGrid} label={grid ? "List" : "Grid"} onClick={() => setGrid(!grid)} />
            <ToolButton icon={RefreshCw} label="Refresh" onClick={() => load(dir)} />
            {unlocked ? (
              <button onClick={lockNow} title="Lock now" className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium border border-[var(--warning)] text-[var(--warning)]">
                <Unlock className="w-3.5 h-3.5" />{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} · Lock
              </button>
            ) : (
              <ToolButton icon={Lock} label="Unlock" onClick={() => setDialog({ kind: "unlock", error: "" })} />
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {picked.length > 0 ? (
              <>
                <span className="text-xs text-[var(--foreground-muted)] mr-1">{picked.length} selected</span>
                <ToolButton icon={Download} label="Download" onClick={() => download(picked.map((e) => join(dir, e.name)))} />
                <ToolButton icon={Copy} label="Copy" onClick={() => { setClip({ mode: "copy", paths: picked.map((e) => join(dir, e.name)) }); setSelected(new Set()); }} />
                <ToolButton icon={Scissors} label="Cut" disabled={!writable} onClick={() => { setClip({ mode: "move", paths: picked.map((e) => join(dir, e.name)) }); setSelected(new Set()); }} />
                <ToolButton icon={Pencil} label="Rename" disabled={!writable || picked.length !== 1} onClick={() => rename(picked[0])} />
                <ToolButton icon={Trash2} label="Delete" danger disabled={!writable || !!busy} onClick={remove} />
                <ToolButton icon={X} label="Clear" onClick={() => setSelected(new Set())} />
              </>
            ) : (
              <>
                <ToolButton icon={Upload} label="Upload" disabled={!writable || !!busy} onClick={() => fileInput.current?.click()} />
                <ToolButton icon={FolderPlus} label="New folder" disabled={!writable || !!busy} onClick={() => create("mkdir")} />
                <ToolButton icon={FilePlus} label="New file" disabled={!writable || !!busy} onClick={() => create("touch")} />
              </>
            )}
            {clip && (
              <span className="ml-auto flex items-center gap-2">
                <ToolButton icon={ClipboardPaste} label={`Paste ${clip.paths.length}`} disabled={!writable || !!busy} onClick={paste} />
                <ToolButton icon={X} label="Cancel" onClick={() => setClip(null)} />
              </span>
            )}
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => { upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          </div>
        </div>

        {(busy || loading) && <div className="px-4 py-2 text-xs flex items-center gap-2 text-[var(--accent)]"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {busy || "Loading"}…</div>}
        {error && (
          <div className="px-4 py-2 text-sm text-[var(--danger)] break-words">
            {error}
            {refused && !unlocked && <button onClick={() => setDialog({ kind: "unlock", error: "" })} className="ml-2 underline text-[var(--accent)]">Unlock</button>}
          </div>
        )}
        {data?.truncated && <div className="px-4 py-2 text-xs text-[var(--warning)]">Showing the first {data.entries.length} items.</div>}

        {!loading && entries.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-[var(--foreground-muted)]">{search ? "No matches." : writable ? "Empty folder. Drop files here." : "Nothing to show."}</p>
        ) : grid ? (
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2 p-3">
            {entries.map((e) => (
              <div key={e.name} className={clsx("relative rounded-lg border p-3 text-center", selected.has(e.name) ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-transparent hover:bg-white/5")}>
                <input type="checkbox" aria-label={`Select ${e.name}`} checked={selected.has(e.name)} onChange={() => toggle(e.name)} className="absolute top-2 left-2 accent-[var(--accent)]" />
                <button onClick={() => openEntry(e)} className="w-full">
                  <EntryIcon entry={e} className="w-10 h-10 mx-auto mb-2" />
                  <span className="block text-xs truncate" title={e.name}>{e.name}</span>
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm table-fixed">
            <thead className="text-xs uppercase tracking-wider text-[var(--foreground-muted)]">
              <tr className="border-b border-[var(--border)]">
                <th className="w-10 py-2 pl-4 text-left">
                  <input type="checkbox" aria-label="Select all" className="accent-[var(--accent)]" checked={entries.length > 0 && picked.length === entries.length}
                    onChange={(e) => setSelected(e.target.checked ? new Set(entries.map((x) => x.name)) : new Set())} />
                </th>
                <th className="py-2 text-left font-medium"><button onClick={() => sortBy("name")}>Name{arrow("name")}</button></th>
                <th className="py-2 pr-4 w-24 text-right font-medium"><button onClick={() => sortBy("size")}>Size{arrow("size")}</button></th>
                <th className="py-2 w-32 text-left font-medium hidden md:table-cell">Modified</th>
                <th className="py-2 w-28 text-left font-medium hidden lg:table-cell">Mode</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.name} className={clsx("border-b border-[var(--border)] last:border-0", selected.has(e.name) ? "bg-[var(--accent)]/10" : "hover:bg-white/[0.02]")}>
                  <td className="py-2.5 pl-4"><input type="checkbox" aria-label={`Select ${e.name}`} checked={selected.has(e.name)} onChange={() => toggle(e.name)} className="accent-[var(--accent)]" /></td>
                  <td className="py-2.5">
                    <button onClick={() => openEntry(e)} className="flex items-center gap-2.5 max-w-full text-left">
                      <EntryIcon entry={e} className="w-4 h-4 shrink-0" />
                      <span className="truncate" title={e.name}>{e.name}</span>
                      {e.link && <span className="text-xs text-[var(--foreground-muted)]">↗</span>}
                    </button>
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono text-xs text-[var(--foreground-muted)]">{e.dir ? "—" : fmtSize(e.size)}</td>
                  <td className="py-2.5 font-mono text-xs text-[var(--foreground-muted)] hidden md:table-cell">{e.modified}</td>
                  <td className="py-2.5 font-mono text-xs text-[var(--foreground-muted)] hidden lg:table-cell">{e.mode}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {dialog && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onKeyDown={(e) => e.key === "Escape" && closeEditor()}>
          <div className={clsx("w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4",
            dialog.kind === "edit" || dialog.kind === "image" ? "max-w-4xl" : "max-w-sm")}>
            {dialog.kind === "name" && (
              <form className="space-y-4" onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("name") ?? "");
                if (!name || name.includes("/")) return;
                setDialog(null);
                dialog.submit(name);
              }}>
                <h2 className="font-semibold">{dialog.title}</h2>
                <input name="name" autoFocus defaultValue={dialog.value} autoComplete="off" className="w-full h-9 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-sm outline-none focus:border-[var(--accent)]" />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setDialog(null)} className="h-9 px-4 rounded-lg text-sm border border-[var(--border)]">Cancel</button>
                  <button type="submit" className="h-9 px-4 rounded-lg text-sm bg-[var(--accent)] text-[var(--accent-foreground)]">OK</button>
                </div>
              </form>
            )}
            {dialog.kind === "unlock" && (
              <form className="space-y-4" onSubmit={(e) => {
                e.preventDefault();
                submitUnlock(String(new FormData(e.currentTarget).get("password") ?? ""));
              }}>
                <h2 className="font-semibold">Unlock protected files</h2>
                <p className="text-sm text-[var(--foreground-muted)]">Enter your router password. You get 10 minutes to view, download and edit protected files.</p>
                <input name="password" type="password" autoFocus required autoComplete="off" placeholder="Router password" className="w-full h-9 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-sm outline-none focus:border-[var(--accent)]" />
                {dialog.error && <p className="text-sm text-[var(--danger)]">{dialog.error}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setDialog(null)} className="h-9 px-4 rounded-lg text-sm border border-[var(--border)]">Cancel</button>
                  <button type="submit" disabled={!!busy} className="h-9 px-4 rounded-lg text-sm bg-[var(--accent)] text-[var(--accent-foreground)] disabled:opacity-40">Unlock</button>
                </div>
              </form>
            )}
            {dialog.kind === "confirm" && (
              <>
                <h2 className="font-semibold break-all">{dialog.title}</h2>
                <p className="text-sm text-[var(--foreground-muted)]">{dialog.body}</p>
                <div className="flex justify-end gap-2">
                  <button autoFocus onClick={() => setDialog(null)} className="h-9 px-4 rounded-lg text-sm border border-[var(--border)]">Cancel</button>
                  <button onClick={() => { setDialog(null); dialog.submit(); }} className="h-9 px-4 rounded-lg text-sm bg-[var(--danger)] text-white">{dialog.action}</button>
                </div>
              </>
            )}
            {(dialog.kind === "edit" || dialog.kind === "image") && (
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-mono text-sm break-all">{dialog.path}</h2>
                <button onClick={closeEditor} aria-label="Close"><X className="w-4 h-4" /></button>
              </div>
            )}
            {dialog.kind === "edit" && (
              <>
                <textarea autoFocus spellCheck={false} readOnly={!canSave(dialog.path)} value={dialog.content} onChange={(e) => setDialog({ ...dialog, content: e.target.value })}
                  className="w-full h-[60vh] p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] font-mono text-xs leading-relaxed outline-none focus:border-[var(--accent)] resize-none whitespace-pre" />
                <div className="flex justify-end gap-2">
                  <button onClick={() => download([dialog.path])} className="h-9 px-4 rounded-lg text-sm border border-[var(--border)]">Download</button>
                  {canSave(dialog.path) && <button disabled={!!busy || dialog.content === dialog.original} onClick={() => save(dialog)}
                    className="h-9 px-4 rounded-lg text-sm bg-[var(--accent)] text-[var(--accent-foreground)] disabled:opacity-40">Save</button>}
                </div>
              </>
            )}
            {dialog.kind === "image" && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url("image", dialog.path)} alt={baseName(dialog.path)} className="max-h-[70vh] mx-auto rounded-lg" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
