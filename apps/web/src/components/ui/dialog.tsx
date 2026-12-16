"use client";

import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { IconButton } from "./icon-button";

export const DialogRoot = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  bodyClassName,
  hideClose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  hideClose?: boolean;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="anim-overlay fixed inset-0 z-[60] bg-[var(--overlay)]" />
        <D.Content
          className={cn(
            "anim-dialog fixed top-1/2 left-1/2 z-[61] flex max-h-[min(88vh,820px)] w-[calc(100vw-24px)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col",
            "rounded-3xl border border-border bg-bg shadow-pop",
            className,
          )}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="flex items-start gap-3 px-6 pt-5 pb-3">
            <div className="min-w-0 flex-1">
              <D.Title className="text-[17px] font-semibold tracking-tight">{title}</D.Title>
              {description ? <D.Description className="mt-1 text-[13px] text-muted">{description}</D.Description> : <D.Description className="sr-only">{typeof title === "string" ? title : ""}</D.Description>}
            </div>
            {!hideClose ? (
              <D.Close asChild>
                <IconButton label="Schließen" size="sm" tooltip={false} className="-mr-2">
                  <X />
                </IconButton>
              </D.Close>
            ) : null}
          </div>
          <div className={cn("scroll-area min-h-0 flex-1 px-6 pb-5", bodyClassName)}>{children}</div>
          {footer ? <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-3.5">{footer}</div> : null}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function Sheet({
  open,
  onOpenChange,
  side = "right",
  title,
  children,
  className,
  headerExtra,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side?: "right" | "left";
  title: ReactNode;
  children: ReactNode;
  className?: string;
  headerExtra?: ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="anim-overlay fixed inset-0 z-[60] bg-[var(--overlay)]" />
        <D.Content
          className={cn(
            "fixed z-[61] flex flex-col border-border bg-bg shadow-pop",
            "top-[calc(var(--titlebar-h)+8px)] bottom-2 w-[min(520px,calc(100vw-16px))] rounded-3xl border",
            side === "right" ? "anim-sheet-right right-2" : "anim-sheet-left left-2",
            className,
          )}
        >
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
            <D.Title className="min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</D.Title>
            <D.Description className="sr-only">{typeof title === "string" ? title : "Details"}</D.Description>
            {headerExtra}
            <D.Close asChild>
              <IconButton label="Schließen" size="sm" tooltip={false}>
                <X />
              </IconButton>
            </D.Close>
          </div>
          <div className="min-h-0 flex-1">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** Small confirm dialog. */
export function Confirm({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Bestätigen",
  danger,
  onConfirm,
  loading,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  loading?: boolean;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="anim-overlay fixed inset-0 z-[70] bg-[var(--overlay)]" />
        <D.Content className="anim-dialog fixed top-1/2 left-1/2 z-[71] w-[calc(100vw-24px)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-border bg-bg p-6 shadow-pop">
          <D.Title className="text-[16px] font-semibold">{title}</D.Title>
          <D.Description className="mt-1.5 text-[13px] text-muted">{description ?? ""}</D.Description>
          <div className="mt-5 flex justify-end gap-2">
            <D.Close asChild>
              <button className="h-9 rounded-full px-4 text-sm font-medium hover:bg-hover">Abbrechen</button>
            </D.Close>
            <button
              disabled={loading}
              onClick={onConfirm}
              className={cn(
                "h-9 rounded-full px-4 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-50",
                danger ? "bg-danger text-white" : "bg-accent text-accent-fg",
              )}
            >
              {confirmLabel}
            </button>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
