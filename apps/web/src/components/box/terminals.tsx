"use client";

import type { BoxTerminal } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, SquareTerminal, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { cn, errorMessage } from "@/lib/utils";
import { TerminalView } from "./terminal-view";

const qkTerminals = ["box", "terminals"] as const;

/** Terminal tab of the box page: several shells, each in its own tab. */
export function Terminals({ visible }: { visible: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: qkTerminals, queryFn: () => api.call("GET /api/box/terminals"), staleTime: 10_000 });
  const terminals = q.data?.terminals ?? [];
  const max = q.data?.max ?? 4;
  const [activeId, setActiveId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const active = terminals.find((t) => t.id === activeId) ?? terminals[0];

  const setList = useCallback(
    (fn: (list: BoxTerminal[]) => BoxTerminal[]) =>
      qc.setQueryData(qkTerminals, (old: typeof q.data) => ({ max: old?.max ?? 4, terminals: fn(old?.terminals ?? []) })),
    [qc], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const create = useCallback(async () => {
    setCreating(true);
    try {
      // Rough initial size; the view sends the real size after fitting.
      const t = await api.call("POST /api/box/terminals", { body: { cols: 120, rows: 32 } });
      setList((list) => [...list, t]);
      setActiveId(t.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }, [setList]);

  const close = async (id: string) => {
    setList((list) => list.filter((t) => t.id !== id));
    await api.call("DELETE /api/box/terminals/:id", { params: { id } }).catch(() => undefined);
  };

  const onExit = useCallback(
    (id: string) => {
      // Leave the "[Sitzung beendet]" line visible for a moment.
      setTimeout(() => setList((list) => list.filter((t) => t.id !== id)), 1200);
    },
    [setList],
  );

  // Open a first terminal automatically when the tab is shown and none exists.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!visible || autoOpened.current || !q.isSuccess || terminals.length > 0) return;
    autoOpened.current = true;
    void create();
  }, [visible, q.isSuccess, terminals.length, create]);

  if (q.isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner className="size-5" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="no-scrollbar flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-3">
        {terminals.map((t) => (
          <div
            key={t.id}
            className={cn(
              "group flex h-8 shrink-0 items-center gap-1 rounded-full pr-1 pl-3 text-[13px] font-medium transition-colors duration-[120ms]",
              t.id === active?.id ? "bg-surface-2 text-fg" : "text-muted hover:bg-hover hover:text-fg",
            )}
          >
            <button className="flex items-center gap-1.5" onClick={() => setActiveId(t.id)}>
              <SquareTerminal className="size-3.5" />
              {t.title}
            </button>
            <IconButton label="Terminal schließen" size="sm" tooltip={false} className="size-6 [&_svg]:size-3.5" onClick={() => void close(t.id)}>
              <X />
            </IconButton>
          </div>
        ))}
        <IconButton label={terminals.length >= max ? `Höchstens ${max} Terminals` : "Neues Terminal"} size="sm" disabled={creating || terminals.length >= max} onClick={() => void create()}>
          {creating ? <Spinner className="size-4" /> : <Plus />}
        </IconButton>
      </div>
      <div className="relative min-h-0 flex-1 bg-bg">
        {terminals.map((t) => (
          <TerminalView key={t.id} id={t.id} active={visible && t.id === active?.id} onExit={onExit} />
        ))}
        {terminals.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-surface">
              <SquareTerminal className="size-5 text-muted" />
            </span>
            <p className="max-w-xs text-[13px] text-muted">Eine Kommandozeile in deiner Box, als Benutzer „bibu“ im Box-Ordner.</p>
            <Button variant="primary" size="sm" loading={creating} onClick={() => void create()}>
              <Plus className="size-3.5" /> Terminal öffnen
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
