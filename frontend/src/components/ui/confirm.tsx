"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ApiError } from "@/lib/api";
import { Button } from "./button";
import { FailureNotice } from "./notice";
import { useToast } from "./toast";

export interface Confirmation {
  /** A short question, such as "Turn off this link?" */
  title: string;
  /** What will happen. */
  body: ReactNode;
  /** Names the action, never "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  /** Danger when something is lost or someone loses access. */
  tone?: "default" | "danger";
  /** The change itself. The dialog stays open until it's done, and shows why if it fails. */
  run?: () => Promise<unknown>;
  /** On the button while it runs, such as "Sending…" */
  workingLabel?: string;
  failureTitle?: string;
  /** Shown briefly afterwards, for when the page itself doesn't make success obvious. */
  success?: string;
}

type Confirm = (confirmation: Confirmation) => Promise<boolean>;
type Request = Confirmation & { id: number; settle: (confirmed: boolean) => void };

const ConfirmContext = createContext<Confirm | null>(null);

/** Asks in a dialog. True once confirmed and done, false if they changed their mind. */
export function useConfirm(): Confirm {
  const confirm = use(ConfirmContext);
  if (!confirm) throw new Error("useConfirm must be used inside ConfirmProvider");
  return confirm;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);
  const lastId = useRef(0);
  const toast = useToast();

  const confirm = useCallback<Confirm>(
    (confirmation) =>
      new Promise((resolve) => {
        lastId.current += 1;
        const opener = document.activeElement;
        const settle = (confirmed: boolean) => {
          setRequest(null);
          if (confirmed && confirmation.success) toast(confirmation.success);
          resolve(confirmed);
          // The button may have been off while the change ran, and then the browser can't give it focus back.
          requestAnimationFrame(() => {
            if (document.activeElement === document.body && opener instanceof HTMLElement) opener.focus();
          });
        };
        setRequest({ ...confirmation, id: lastId.current, settle });
      }),
    [toast],
  );

  return (
    <ConfirmContext value={confirm}>
      {children}
      {request && <ConfirmDialog key={request.id} request={request} />}
    </ConfirmContext>
  );
}

/** Whether the same request could work next time. A proposal that changed meanwhile, for one, can't. */
function canRetry(error: Error) {
  return !(error instanceof ApiError) || error.detail.retryable || error.detail.code === "NOT_SIGNED_IN";
}

function ConfirmDialog({ request }: { request: Request }) {
  const { title, body, confirmLabel, cancelLabel = "Cancel", tone = "default", run, workingLabel, failureTitle } = request;
  const dialog = useRef<HTMLDialogElement>(null);
  const safeButton = useRef<HTMLButtonElement>(null);
  const pressedOutside = useRef(false);
  const settled = useRef(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const titleId = useId();
  const bodyId = useId();
  const hopeless = error !== null && !canRetry(error);

  useEffect(() => {
    const box = dialog.current;
    if (box && !box.open) box.showModal();
  }, []);

  // The safe choice has focus, so a stray Enter changes nothing.
  useEffect(() => {
    if (!working) safeButton.current?.focus();
  }, [working]);

  function finish(confirmed: boolean) {
    if (settled.current) return;
    settled.current = true;
    dialog.current?.close();
    request.settle(confirmed);
  }

  async function proceed() {
    if (!run) {
      finish(true);
      return;
    }
    setError(null);
    setWorking(true);
    dialog.current?.focus(); // Both buttons go off, and focus must stay in here.
    try {
      await run();
      finish(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error("Try again."));
      setWorking(false);
    }
  }

  function clickedOutside(event: MouseEvent) {
    // Only when the press began there too, so dragging out of the box doesn't close it.
    if (event.target === dialog.current && pressedOutside.current && !working) finish(false);
  }

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      aria-busy={working}
      tabIndex={-1}
      onMouseDown={(event) => {
        pressedOutside.current = event.target === dialog.current;
      }}
      onClick={clickedOutside}
      // Handled here because browsers can close a dialog on Escape whatever onCancel says.
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        if (!working) finish(false);
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!working) finish(false);
      }}
      // For other ways to close it, such as the back gesture on a phone.
      onClose={() => {
        if (settled.current) return;
        if (working) dialog.current?.showModal();
        else finish(false);
      }}
      className="confirm-dialog m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-line bg-surface text-ink shadow-xl outline-none"
    >
      <div className="space-y-5 p-5 sm:p-6">
        <div className="space-y-2">
          <h2 id={titleId} className="wrap-anywhere text-lg font-semibold">
            {title}
          </h2>
          <div id={bodyId} className="wrap-anywhere space-y-2 text-sm">
            {body}
          </div>
        </div>
        {error && <FailureNotice title={failureTitle ?? "That didn't work"} error={error} />}
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <Button ref={safeButton} variant="secondary" disabled={working} onClick={() => finish(false)}>
            {hopeless ? "Close" : cancelLabel}
          </Button>
          {!hopeless && (
            <Button variant={tone === "danger" ? "danger" : "primary"} disabled={working} onClick={proceed}>
              {working ? (workingLabel ?? "Working…") : error ? "Try again" : confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}
