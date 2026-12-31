"use client";

import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";

const SHOWN_MS = 5000;

type ShowToast = (text: string) => void;

const ToastContext = createContext<ShowToast | null>(null);

/** Says briefly that something worked. Only for successes: a failure stays on the page until it's dealt with. */
export function useToast(): ShowToast {
  const show = use(ToastContext);
  if (!show) throw new Error("useToast must be used inside ToastProvider");
  return show;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const lastId = useRef(0);
  const show = useCallback<ShowToast>((text) => {
    lastId.current += 1;
    setToast({ id: lastId.current, text });
  }, []);
  const hide = useCallback(() => setToast(null), []);

  return (
    <ToastContext value={show}>
      {children}
      {/* Always on the page, because screen readers only announce changes to something already there. */}
      <div role="status" className="sr-only">
        {toast && <p key={toast.id}>{toast.text}</p>}
      </div>
      {toast && <Toast key={toast.id} text={toast.text} onHide={hide} />}
    </ToastContext>
  );
}

function Toast({ text, onHide }: { text: string; onHide: () => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(onHide, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [paused, onHide]);

  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center sm:justify-end">
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className="toast pointer-events-auto flex max-w-sm items-center gap-2 rounded-md bg-ink py-1 pl-4 pr-1 text-sm text-white shadow-lg"
      >
        <p aria-hidden="true" className="wrap-anywhere min-w-0 py-2">
          {text}
        </p>
        <button
          type="button"
          aria-label="Dismiss message"
          onClick={onHide}
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-white/15 focus-visible:-outline-offset-2 focus-visible:outline-white"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m5 5 10 10M15 5 5 15" />
          </svg>
        </button>
      </div>
    </div>
  );
}
