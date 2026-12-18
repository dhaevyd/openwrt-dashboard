"use client";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useEscape } from "@/lib/use-escape";

export type ConfirmRequest = {
  title: string;
  description?: string;
  confirmLabel?: string;
  danger?: boolean;
};

type ToastKind = "success" | "error" | "info";
type ToastItem = { id: number; kind: ToastKind; message: string };
type ToastApi = {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
};

type PendingConfirm = ConfirmRequest & { resolve: (ok: boolean) => void };

const ConfirmContext = createContext<((req: ConfirmRequest) => Promise<boolean>) | null>(null);
const ToastContext = createContext<ToastApi | null>(null);

export function UiFeedbackProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const confirm = useCallback((req: ConfirmRequest) => {
    return new Promise<boolean>((resolve) => {
      setPending({ ...req, resolve });
    });
  }, []);

  const closeConfirm = useCallback(
    (ok: boolean) => {
      setPending((cur) => {
        cur?.resolve(ok);
        return null;
      });
    },
    [],
  );

  useEscape(Boolean(pending), () => closeConfirm(false));

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, message: string) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-3), { id, kind, message }]);
      setTimeout(() => dismiss(id), 4000);
    },
    [dismiss],
  );

  const toastApi: ToastApi = {
    success: useCallback((m: string) => push("success", m), [push]),
    error: useCallback((m: string) => push("error", m), [push]),
    info: useCallback((m: string) => push("info", m), [push]),
  };

  return (
    <ToastContext.Provider value={toastApi}>
      <ConfirmContext.Provider value={confirm}>
        {children}

        {pending && (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={(e) => e.target === e.currentTarget && closeConfirm(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-5"
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center border ${
                      pending.danger !== false
                        ? "bg-red-500/15 border-red-500/30 text-red-400"
                        : "bg-blue-500/15 border-blue-500/30 text-blue-400"
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-semibold">{pending.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => closeConfirm(false)}
                  aria-label="Close"
                  className="text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {pending.description && (
                <p className="text-xs text-[var(--foreground-muted)] mb-4 whitespace-pre-line leading-relaxed">
                  {pending.description}
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => closeConfirm(false)}
                  className="text-sm px-3 py-1.5 rounded-lg text-[var(--foreground-muted)] hover:text-[var(--foreground)] hover:bg-[var(--nav-hover)] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => closeConfirm(true)}
                  className={`text-sm px-4 py-1.5 rounded-lg text-white transition-colors ${
                    pending.danger !== false
                      ? "bg-red-500 hover:bg-red-600"
                      : "bg-blue-500 hover:bg-blue-600"
                  }`}
                >
                  {pending.confirmLabel ?? "Confirm"}
                </button>
              </div>
            </div>
          </div>
        )}

        {toasts.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
          >
            {toasts.map((t) => (
              <div
                key={t.id}
                className="pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl text-xs"
              >
                {t.kind === "success" && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
                {t.kind === "error" && <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />}
                {t.kind === "info" && <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />}
                <span className="flex-1 text-[var(--foreground)] leading-snug">{t.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss"
                  className="text-[var(--foreground-muted)] hover:text-[var(--foreground)] shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </ConfirmContext.Provider>
    </ToastContext.Provider>
  );
}

export function useConfirm() {
  const fn = useContext(ConfirmContext);
  if (!fn) throw new Error("useConfirm must be used inside UiFeedbackProvider");
  return fn;
}

export function useToast() {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast must be used inside UiFeedbackProvider");
  return api;
}
