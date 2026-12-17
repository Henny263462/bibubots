"use client";

import { BOX_HOME } from "@bibubots/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Folder } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { crumbs } from "@/lib/box-files";
import { cn } from "@/lib/utils";

/** Ask for a file or folder name (new folder, rename). */
export function NameDialog({
  open,
  title,
  initial,
  confirmLabel,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  title: string;
  initial: string;
  confirmLabel: string;
  onOpenChange: (v: boolean) => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  // Reset the field whenever the dialog opens (state adjusted during render, no effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setName(initial);
  }
  const invalid = !name.trim() || /[/\\]/.test(name) || name === "." || name === "..";
  const submit = async () => {
    if (invalid) return;
    setBusy(true);
    try {
      await onSubmit(name.trim());
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Abbrechen
          </Button>
          <Button variant="primary" loading={busy} disabled={invalid} onClick={() => void submit()}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <Input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => {
          // Select the name without the extension.
          const dot = e.target.value.lastIndexOf(".");
          e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") void submit();
        }}
      />
      {name && invalid ? <p className="mt-2 text-[12px] text-danger">Der Name darf keinen Schrägstrich enthalten.</p> : null}
    </Dialog>
  );
}

/** Pick a target folder (move). Lists only folders. */
export function MoveDialog({
  open,
  count,
  start,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  count: number;
  start: string;
  onOpenChange: (v: boolean) => void;
  onSubmit: (toDir: string) => Promise<void>;
}) {
  const [dir, setDir] = useState(start);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDir(start);
  }
  const q = useQuery({
    queryKey: ["box", "files", dir, "0"],
    queryFn: () => api.call("GET /api/box/files", { query: { path: dir, hidden: "0" } }),
    enabled: open,
  });
  const folders = (q.data?.entries ?? []).filter((e) => e.dir);
  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit(dir);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={count > 1 ? `${count} Einträge verschieben` : "Verschieben"}
      description="Wähle den Zielordner."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Abbrechen
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Hierher verschieben
          </Button>
        </>
      }
    >
      <div className="mb-2 flex flex-wrap items-center gap-0.5 text-[13px]">
        {crumbs(dir).map((c, i, all) => (
          <span key={c.path} className="flex items-center gap-0.5">
            <button
              className={cn("rounded-lg px-1.5 py-0.5 hover:bg-hover", i === all.length - 1 ? "font-medium text-fg" : "text-muted")}
              onClick={() => setDir(c.path)}
            >
              {c.label}
            </button>
            {i < all.length - 1 ? <ChevronRight className="size-3.5 text-muted" /> : null}
          </span>
        ))}
      </div>
      <div className="h-64 overflow-y-auto rounded-2xl border border-border p-1">
        {q.isLoading ? (
          <Spinner className="mx-auto mt-10 size-5 text-muted" />
        ) : folders.length === 0 ? (
          <p className="mt-10 text-center text-[13px] text-muted">{dir === BOX_HOME ? "Keine Ordner." : "Keine Unterordner."}</p>
        ) : (
          folders.map((f) => (
            <button
              key={f.path}
              onClick={() => setDir(f.path)}
              className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13.5px] transition-colors duration-[120ms] hover:bg-hover"
            >
              <Folder className="size-4 shrink-0" />
              <span className="truncate">{f.name}</span>
            </button>
          ))
        )}
      </div>
    </Dialog>
  );
}
