
"use client";

import { useState, type FormEvent } from "react";
import {
  Activity,
  Route,
  Search,
  Play,
  Loader2,
  Terminal,
  CheckCircle2,
  AlertCircle,
  Clock,
  TerminalSquare,
} from "lucide-react";

type DiagnosticTool = "ping" | "traceroute" | "nslookup";

type DiagnosticResult = {
  output: string;
  durationMs?: number;
  exitCode?: number | null;
  success?: boolean;
  error?: string;
};

type ToolConfig = {
  id: DiagnosticTool;
  title: string;
  description: string;
  placeholder: string;
  inputHint: string;
  icon: typeof Activity;
  inputMode: "numeric" | "text";
  maxLength: number;
};

const tools: ToolConfig[] = [
  {
    id: "ping",
    title: "IPv4 Ping",
    description:
      "Test connectivity to an IPv4 address using four ICMP packets.",
    placeholder: "e.g. 1.1.1.1",
    inputHint: "IPv4 address only",
    icon: Activity,
    inputMode: "numeric",
    maxLength: 15,
  },
  {
    id: "traceroute",
    title: "IPv4 Traceroute",
    description:
      "Trace the network route from your router to an IPv4 destination.",
    placeholder: "e.g. 8.8.8.8",
    inputHint: "IPv4 address only",
    icon: Route,
    inputMode: "numeric",
    maxLength: 15,
  },
  {
    id: "nslookup",
    title: "NSLookup",
    description:
      "Look up DNS records for a hostname or perform a reverse lookup.",
    placeholder: "e.g. google.com",
    inputHint: "Hostname or IPv4 address",
    icon: Search,
    inputMode: "text",
    maxLength: 253,
  },
];

function DiagnosticCard({ tool }: { tool: ToolConfig }) {
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DiagnosticResult | null>(null);

  const Icon = tool.icon;

  function handleInput(value: string) {
    // Restrict input characters before it reaches the API.
    const allowed =
      tool.id === "nslookup"
        ? value.replace(/[^a-zA-Z0-9.-]/g, "")
        : value.replace(/[^0-9.]/g, "");

    setTarget(allowed);
  }

  async function runDiagnostic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!target.trim() || loading) return;

    setLoading(true);
    setResult(null);

    try {
      const response = await fetch("/api/diagnostics", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tool: tool.id,
          target: target.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setResult({
          error: data.error || "Diagnostic request failed.",
          output: data.output || "",
        });
        return;
      }

      setResult(data);
    } catch (error) {
      setResult({
        error:
          error instanceof Error
            ? error.message
            : "Unable to contact the dashboard API.",
        output: "",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] overflow-hidden">
      {/* Tool header */}
      <div className="flex items-start gap-3 p-5">
        <div className="rounded-lg bg-blue-500/10 p-2.5 text-blue-400">
          <Icon className="h-5 w-5" />
        </div>

        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-[var(--foreground)]">
            {tool.title}
          </h2>
          <p className="mt-1 text-sm text-[var(--foreground-muted)]">
            {tool.description}
          </p>
        </div>
      </div>

      {/* Input and run button */}
      <form
        onSubmit={runDiagnostic}
        className="flex flex-col gap-3 px-5 pb-5 sm:flex-row sm:items-end"
      >
        <div className="min-w-0 flex-1">
          <label
            htmlFor={`target-${tool.id}`}
            className="mb-1.5 block text-xs font-medium text-[var(--foreground-muted)]"
          >
            {tool.inputHint}
          </label>

          <input
            id={`target-${tool.id}`}
            type="text"
            inputMode={tool.inputMode}
            autoComplete="off"
            spellCheck={false}
            maxLength={tool.maxLength}
            required
            value={target}
            onChange={(event) => handleInput(event.target.value)}
            placeholder={tool.placeholder}
            disabled={loading}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-sm text-[var(--foreground)] placeholder:text-[var(--foreground-muted)] focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !target.trim()}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-w-28"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Running
            </>
          ) : (
            <>
              <Play className="h-4 w-4" />
              Run
            </>
          )}
        </button>
      </form>

      {/* Results */}
      {result && (
        <div className="border-t border-[var(--border)]">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Terminal className="h-4 w-4 text-[var(--foreground-muted)]" />
              Results
            </div>

            <div className="flex items-center gap-3">
              {result.durationMs !== undefined && (
                <span className="flex items-center gap-1 text-xs text-[var(--foreground-muted)]">
                  <Clock className="h-3.5 w-3.5" />
                  {(result.durationMs / 1000).toFixed(2)}s
                </span>
              )}

              {result.error ? (
                <span className="flex items-center gap-1 text-xs text-red-400">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Error
                </span>
              ) : result.success ? (
                <span className="flex items-center gap-1 text-xs text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Completed
                </span>
              ) : (
                <span className="flex items-center gap-1 text-xs text-amber-400">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Command returned an error
                </span>
              )}
            </div>
          </div>

          <div className="mx-5 mb-5 overflow-hidden rounded-lg border border-[var(--border)] bg-black/90">
            <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2">
              <span className="h-2 w-2 rounded-full bg-red-400" />
              <span className="h-2 w-2 rounded-full bg-yellow-400" />
              <span className="h-2 w-2 rounded-full bg-green-400" />
              <span className="ml-2 text-xs text-white/50">
                {tool.id} — {target}
              </span>
            </div>

            <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-6 text-green-300">
              {result.error && `${result.error}\n`}
              {result.output || "No output returned."}
            </pre>
          </div>
        </div>
      )}
    </section>
  );
}

export default function DiagnosticsPage() {
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <TerminalSquare className="h-6 w-6 text-blue-400" />
          <h1 className="text-2xl font-semibold text-[var(--foreground)]">
            Diagnostics
          </h1>
        </div>

        <p className="mt-1 text-sm text-[var(--foreground-muted)]">
          Run network diagnostic tools directly from your OpenWrt router.
        </p>
      </div>

      <div className="space-y-4">
        {tools.map((tool) => (
          <DiagnosticCard key={tool.id} tool={tool} />
        ))}
      </div>

      <div className="flex items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
        <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-[var(--foreground-muted)]" />
        <p className="text-xs leading-5 text-[var(--foreground-muted)]">
          Commands execute on the router over SSH. Ping sends exactly four
          packets. Traceroute is limited to 20 hops, with a two-second
          response wait per hop. Results are displayed here after execution.
        </p>
      </div>
    </div>
  );
}
