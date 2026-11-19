"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

export interface DialogRequest {
  kind: "confirm" | "alert";
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm?: () => void;
  onCancel?: () => void;
}

/**
 * In-app confirm/alert modal matching the Couch Party theme. Replaces native
 * window.confirm()/window.alert() dialogs that show domain chrome or fail in
 * in-app browsers.
 */
export function ConfirmDialog({
  dialog,
  onClose,
}: {
  dialog: DialogRequest | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const bodyId = useId();
  const defaultBtnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef(dialog);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    dialogRef.current = dialog;
    onCloseRef.current = onClose;
  }, [dialog, onClose]);

  const open = Boolean(dialog);
  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    defaultBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        dialogRef.current?.onCancel?.();
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab") {
        const panel = panelRef.current;
        if (!panel) return;
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const active = document.activeElement as HTMLElement | null;
        const idx = active ? focusables.indexOf(active) : -1;
        if (e.shiftKey) {
          if (idx <= 0) {
            e.preventDefault();
            focusables[focusables.length - 1].focus();
          }
        } else if (idx === -1 || idx >= focusables.length - 1) {
          e.preventDefault();
          focusables[0].focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      prevFocus?.focus?.();
    };
  }, [open]);

  if (!dialog) return null;

  const isAlert = dialog.kind === "alert";
  const heading = dialog.title ?? (isAlert ? "Notice" : "Are you sure?");

  const dismiss = () => {
    dialog.onCancel?.();
    onClose();
  };

  const accept = () => {
    const fn = dialog.onConfirm;
    onClose();
    fn?.();
  };

  const modal = (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
    >
      <button
        type="button"
        tabIndex={-1}
        className="anim-fade absolute inset-0 bg-black/70 backdrop-blur-[2px]"
        aria-label={isAlert ? "Dismiss dialog" : "Cancel"}
        onClick={dismiss}
      />
      <div
        ref={panelRef}
        className="anim-pop panel relative flex w-full max-w-sm flex-col gap-4 border-line bg-bg-2 p-5 shadow-2xl"
      >
        <div className="flex flex-col gap-2">
          <h2 id={titleId} className="font-display text-xl font-extrabold">
            {heading}
          </h2>
          <p id={bodyId} className="text-base leading-snug text-muted">
            {dialog.message}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {!isAlert && (
            <button
              ref={defaultBtnRef}
              type="button"
              className="btn btn-ghost min-h-12 flex-1 text-base"
              onClick={dismiss}
            >
              {dialog.cancelLabel ?? "Cancel"}
            </button>
          )}
          <button
            ref={isAlert ? defaultBtnRef : undefined}
            type="button"
            className={`btn min-h-12 flex-1 text-base ${dialog.danger ? "btn-danger" : "btn-primary"}`}
            onClick={accept}
          >
            {dialog.confirmLabel ?? (isAlert ? "OK" : "OK")}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
