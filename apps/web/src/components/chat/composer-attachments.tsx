"use client";

import type { AttachmentInfo } from "@bibubots/shared";
import { FileText, RotateCw, X } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn, errorMessage, formatBytes, localId } from "@/lib/utils";

// ---------- Attachments ----------

export interface PendingAttachment {
  id: string;
  file: File;
  previewUrl: string | null;
  status: "uploading" | "done" | "error";
  /** Upload progress 0..1 while uploading. */
  progress: number;
  info?: AttachmentInfo;
}

const MAX_FILE = 50 * 1024 * 1024;

export function useAttachments() {
  const [items, setItems] = useState<PendingAttachment[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const controllers = useRef(new Map<string, AbortController>());

  const patchItem = useCallback((id: string, patch: Partial<PendingAttachment>) => {
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }, []);

  const upload = useCallback(
    (item: PendingAttachment) => {
      const ctrl = new AbortController();
      controllers.current.set(item.id, ctrl);
      let last = 0;
      api
        .upload(item.file, item.file.name, {
          signal: ctrl.signal,
          onProgress: (fraction) => {
            // Throttle re-renders to visible steps.
            if (fraction < 1 && fraction - last < 0.02) return;
            last = fraction;
            patchItem(item.id, { progress: fraction });
          },
        })
        .then((info) => patchItem(item.id, { status: "done", progress: 1, info }))
        .catch((err) => {
          if (ctrl.signal.aborted) return; // cancelled by the user; the chip is already gone
          patchItem(item.id, { status: "error" });
          toast.error(`Upload fehlgeschlagen: ${errorMessage(err)}`);
        })
        .finally(() => {
          if (controllers.current.get(item.id) === ctrl) controllers.current.delete(item.id);
        });
    },
    [patchItem],
  );

  const add = useCallback(
    (files: File[]) => {
      const fresh: PendingAttachment[] = [];
      for (const file of files) {
        if (file.size > MAX_FILE) {
          toast.error(`${file.name} ist zu groß (max. 50 MB).`);
          continue;
        }
        fresh.push({
          id: localId("att"),
          file,
          previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
          status: "uploading",
          progress: 0,
        });
      }
      if (!fresh.length) return;
      setItems((xs) => [...xs, ...fresh]);
      fresh.forEach(upload);
    },
    [upload],
  );

  /** Removes a chip; a running upload is cancelled. */
  const remove = useCallback((id: string) => {
    controllers.current.get(id)?.abort();
    controllers.current.delete(id);
    setItems((xs) => {
      const x = xs.find((i) => i.id === id);
      if (x?.previewUrl) URL.revokeObjectURL(x.previewUrl);
      return xs.filter((i) => i.id !== id);
    });
  }, []);

  const retry = useCallback(
    (id: string) => {
      const x = itemsRef.current.find((i) => i.id === id);
      if (!x) return;
      patchItem(id, { status: "uploading", progress: 0 });
      upload(x);
    },
    [upload, patchItem],
  );

  /** Clears the list; previews stay alive briefly for the optimistic message. */
  const clear = useCallback(() => {
    const old = itemsRef.current;
    setItems([]);
    setTimeout(() => old.forEach((x) => x.previewUrl && URL.revokeObjectURL(x.previewUrl)), 60_000);
  }, []);

  useEffect(() => {
    const ctrls = controllers.current;
    return () => {
      ctrls.forEach((c) => c.abort());
      itemsRef.current.forEach((x) => x.previewUrl && URL.revokeObjectURL(x.previewUrl));
    };
  }, []);

  return { items, add, remove, retry, clear };
}

export type AttachmentsApi = ReturnType<typeof useAttachments>;

/** Circular determinate progress ring. */
function ProgressRing({ value, className }: { value: number; className?: string }) {
  const r = 9;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6 -rotate-90", className)} aria-hidden>
      <circle cx="12" cy="12" r={r} fill="none" strokeWidth="2.5" className="stroke-fg/15" />
      <circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="stroke-fg transition-[stroke-dashoffset] duration-150 ease-out"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0.03, Math.min(1, value)))}
      />
    </svg>
  );
}

export function AttachmentChip({ item, onRemove, onRetry }: { item: PendingAttachment; onRemove: () => void; onRetry: () => void }) {
  const uploading = item.status === "uploading";
  const pct = Math.round(item.progress * 100);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.15 }}
      className={cn(
        "group/chip relative flex h-14 max-w-[220px] shrink-0 items-center gap-2.5 overflow-hidden rounded-2xl border bg-bg pr-3 pl-1.5",
        item.status === "error" ? "border-danger/50" : "border-border",
      )}
    >
      <span className="relative inline-flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-2">
        {item.previewUrl ? <img src={item.previewUrl} alt="" draggable={false} className="size-full object-cover" /> : <FileText className="size-4 text-muted" />}
        {uploading ? (
          <span className="absolute inset-0 flex items-center justify-center bg-bg/60">
            <ProgressRing value={item.progress} />
          </span>
        ) : null}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-medium">{item.file.name}</span>
        <span className={cn("block text-[11.5px] tabular-nums", item.status === "error" ? "text-danger" : "text-muted")}>
          {item.status === "error"
            ? "Fehlgeschlagen"
            : uploading
              ? `${pct} % · ${formatBytes(item.file.size)}`
              : formatBytes(item.file.size)}
        </span>
      </span>
      {item.status === "error" ? (
        <button onClick={onRetry} aria-label="Erneut hochladen" className="inline-flex size-6 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg">
          <RotateCw className="size-3.5" />
        </button>
      ) : null}
      {uploading ? (
        <span className="absolute inset-x-0 bottom-0 h-0.5 bg-fg/10">
          <span className="block h-full bg-fg transition-[width] duration-150 ease-out" style={{ width: `${pct}%` }} />
        </span>
      ) : null}
      <button
        onClick={onRemove}
        aria-label={uploading ? "Hochladen abbrechen" : "Entfernen"}
        title={uploading ? "Abbrechen" : "Entfernen"}
        className={cn(
          "absolute top-1 right-1 inline-flex size-5 items-center justify-center rounded-full border border-border bg-bg text-muted transition-opacity duration-[120ms] hover:text-fg",
          uploading ? "opacity-100" : "opacity-0 group-hover/chip:opacity-100 [@media(hover:none)]:opacity-100",
        )}
      >
        <X className="size-3" />
      </button>
    </motion.div>
  );
}

