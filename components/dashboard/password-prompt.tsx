"use client";
import { createContext, useCallback, useContext, useState } from "react";
import { KeyRound, X } from "lucide-react";
import { useEscape } from "@/lib/use-escape";

export type PasswordPromptRequest = {
  title: string;
  description?: string;
  confirmLabel?: string;
};

type Pending = PasswordPromptRequest & { resolve: (value: string | null) => void };

const PasswordPromptContext = createContext<((req: PasswordPromptRequest) => Promise<string | null>) | null>(null);

export function PasswordPromptProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [value, setValue] = useState("");

  const ask = useCallback((req: PasswordPromptRequest) => {
    return new Promise<string | null>((resolve) => {
      setValue("");
      setPending({ ...req, resolve });
    });
  }, []);

  const close = useCallback((result: string | null) => {
    setPending((cur) => {
      cur?.resolve(result);
      return null;
    });
    setValue("");
  }, []);

  useEscape(Boolean(pending), () => close(null));

  return (
    <PasswordPromptContext.Provider value={ask}>
      {children}

      {pending && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => e.target === e.currentTarget && close(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (value.trim()) close(value);
            }}
            className="w-full max-w-sm bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-5"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center">
                  <KeyRound className="w-4 h-4 text-blue-400" />
                </div>
                <h3 className="text-sm font-semibold">{pending.title}</h3>
              </div>
              <button type="button" onClick={() => close(null)} className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {pending.description && (
              <p className="text-xs text-[var(--foreground-muted)] mb-3 whitespace-pre-line">{pending.description}</p>
            )}

            <label className="text-xs text-[var(--foreground-muted)] mb-1 block">Dashboard password</label>
            <input
              type="password"
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:outline-none focus:border-blue-500/60"
            />

            <div className="flex items-center justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => close(null)}
                className="text-sm px-3 py-1.5 rounded text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!value.trim()}
                className="text-sm bg-blue-500 hover:bg-blue-600 text-white px-4 py-1.5 rounded disabled:opacity-50 transition-colors"
              >
                {pending.confirmLabel ?? "Confirm"}
              </button>
            </div>
          </form>
        </div>
      )}
    </PasswordPromptContext.Provider>
  );
}

export function usePasswordPrompt() {
  const ask = useContext(PasswordPromptContext);
  if (!ask) throw new Error("usePasswordPrompt must be used inside PasswordPromptProvider");
  return ask;
}
