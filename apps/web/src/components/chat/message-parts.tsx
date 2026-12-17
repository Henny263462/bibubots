"use client";

import type { MessagePart } from "@bibubots/shared";
import * as D from "@radix-ui/react-dialog";
import { Brain, ChevronRight, Download, FileText, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { api } from "@/lib/api";
import { cn, formatBytes } from "@/lib/utils";

// ---------- Attachments ----------

function Lightbox({ src, name, open, onOpenChange }: { src: string; name: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="anim-overlay fixed inset-0 z-[90] bg-black/80" />
        <D.Content className="anim-overlay fixed inset-0 z-[91] flex items-center justify-center p-6" onClick={() => onOpenChange(false)}>
          <D.Title className="sr-only">{name}</D.Title>
          <D.Description className="sr-only">Bildvorschau</D.Description>
          <img src={src} alt={name} draggable={false} className="max-h-full max-w-full rounded-2xl object-contain" onClick={(e) => e.stopPropagation()} />
          <D.Close className="absolute top-[calc(var(--titlebar-h)+16px)] right-4 inline-flex size-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20">
            <X className="size-4" />
          </D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function AttachmentView({ part }: { part: Extract<MessagePart, { type: "attachment" }> }) {
  const [open, setOpen] = useState(false);
  const url = api.attachmentUrl(part.attachmentId);
  if (part.mime.startsWith("image/")) {
    return (
      <>
        <button onClick={() => setOpen(true)} className="block overflow-hidden rounded-2xl border border-border bg-surface">
          <img src={url} alt={part.name} draggable={false} loading="lazy" className="max-h-72 max-w-[min(100%,360px)] object-cover" />
        </button>
        <Lightbox src={url} name={part.name} open={open} onOpenChange={setOpen} />
      </>
    );
  }
  return (
    <a
      href={url}
      download={part.name}
      draggable={false}
      className="flex w-full max-w-xs items-center gap-3 rounded-2xl border border-border bg-bg px-3 py-2.5 transition-colors duration-[120ms] hover:bg-hover"
    >
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2">
        <FileText className="size-4 text-muted" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">{part.name}</span>
        <span className="block text-[12px] text-muted">{formatBytes(part.size)}</span>
      </span>
      <Download className="size-4 shrink-0 text-muted" />
    </a>
  );
}

// ---------- Thinking ----------

export function Thinking({ text, streaming }: { text: string; streaming: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => setOpen((v) => !v)} className="-ml-2 inline-flex h-8 items-center gap-2 rounded-xl px-2 text-[13px] text-muted hover:bg-hover hover:text-fg">
        <Brain className="size-3.5" />
        {streaming ? "Denkt nach …" : "Gedanken"}
        <ChevronRight className={cn("size-3.5 transition-transform duration-[160ms]", open && "rotate-90")} />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="selectable mt-1 mb-2 ml-1 border-l border-border pl-4 text-[13px] whitespace-pre-wrap text-muted">{text}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

