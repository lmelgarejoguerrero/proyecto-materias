"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  className?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/** Native dialogs keep keyboard focus inside, make the background inert and restore focus. */
export function Modal({ open, onClose, labelledBy, className = "", initialFocusRef, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    const focusTarget = initialFocusRef?.current ?? dialog.querySelector<HTMLElement>("[autofocus]");
    focusTarget?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
    };
  }, [initialFocusRef, open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => {
        // Algunos campos (por ejemplo, la búsqueda) consumen Escape para limpiarse;
        // dentro de un diálogo modal preferimos que Escape siempre lo cierre.
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
      className={`app-dialog border border-slate-200 bg-white text-slate-950 shadow-2xl ${className}`}
    >
      {open ? children : null}
    </dialog>
  );
}
