"use client";

import type { Memory } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Brain, Check, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage, formatListTime } from "@/lib/utils";
import { EmptyState, LoadingState, TabToolbar } from "./panel-ui";

function MemoryItem({ memory, onSaved, onDeleted }: { memory: Memory; onSaved: (m: Memory) => void; onDeleted: (id: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memory.content);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      onSaved(await api.call("PATCH /api/memories/:id", { params: { id: memory.id }, body: { content: text } }));
      setEditing(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api.call("DELETE /api/memories/:id", { params: { id: memory.id } });
      onDeleted(memory.id);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <motion.div layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="group/mem rounded-xl px-3 py-2.5 transition-colors duration-[120ms] hover:bg-hover has-[textarea]:bg-surface">
      {editing ? (
        <div className="space-y-2">
          <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} className="min-h-24 text-[13px]" />
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => (setEditing(false), setText(memory.content))}>
              Abbrechen
            </Button>
            <Button size="sm" variant="primary" loading={busy} disabled={!text.trim()} onClick={save}>
              <Check className="size-3.5" /> Speichern
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="selectable text-[13px] leading-relaxed whitespace-pre-wrap">{memory.content}</p>
          <div className="mt-1.5 flex min-h-7 items-center gap-1.5">
            {memory.tags.map((t) => (
              <span key={t} className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">
                {t}
              </span>
            ))}
            <span className="ml-auto text-[11px] text-muted">{formatListTime(memory.updatedAt)}</span>
            <div className="flex opacity-0 transition-opacity duration-[120ms] group-hover/mem:opacity-100 [@media(hover:none)]:opacity-100">
              <IconButton label="Bearbeiten" size="sm" onClick={() => setEditing(true)}>
                <Pencil />
              </IconButton>
              <IconButton label="Löschen" size="sm" onClick={remove} className="hover:text-danger">
                <Trash2 />
              </IconButton>
            </div>
          </div>
        </>
      )}
    </motion.div>
  );
}

export function MemoryTab({ botId }: { botId: string }) {
  const qc = useQueryClient();
  const [scope, setScope] = useState<"bot" | "shared">("bot");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [newText, setNewText] = useState("");
  const [busy, setBusy] = useState(false);
  const key = qk.memories(scope === "bot" ? botId : null);
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const list = await api.call("GET /api/memories", { query: scope === "bot" ? { botId } : {} });
      return scope === "bot" ? list : list.filter((m) => m.botId === null);
    },
  });
  const setList = (fn: (l: Memory[]) => Memory[]) => qc.setQueryData<Memory[]>(key, (old) => fn(old ?? []));
  const term = search.trim().toLowerCase();
  const list = (q.data ?? []).filter((m) => !term || m.content.toLowerCase().includes(term) || m.tags.some((t) => t.toLowerCase().includes(term)));

  const add = async () => {
    setBusy(true);
    try {
      const m = await api.call("POST /api/memories", { body: { botId: scope === "bot" ? botId : null, content: newText.trim(), tags: [] } });
      setList((l) => [m, ...l]);
      setNewText("");
      setAdding(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const total = q.data?.length ?? 0;
  const addButton = (
    <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
      <Plus className="size-3.5" /> Erinnerung hinzufügen
    </Button>
  );

  return (
    <div className="flex h-full flex-col">
      <TabToolbar
        className="mx-auto w-full max-w-[760px]"
        action={
          <IconButton label="Erinnerung hinzufügen" size="sm" variant="outline" onClick={() => setAdding((v) => !v)}>
            <Plus />
          </IconButton>
        }
      >
        <Segmented
          value={scope}
          onChange={setScope}
          options={[
            { value: "bot", label: "Dieser Bot" },
            { value: "shared", label: "Gemeinsam" },
          ]}
        />
      </TabToolbar>
      <div className="scroll-area min-h-0 flex-1 px-2 pb-4">
        <div className="mx-auto w-full max-w-[760px] space-y-2">
          {total > 0 ? (
            <div className="relative px-2">
              <Search className="pointer-events-none absolute top-1/2 left-5 size-3.5 -translate-y-1/2 text-muted" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Gedächtnis durchsuchen"
                aria-label="Gedächtnis durchsuchen"
                className="h-9 w-full rounded-full border border-transparent bg-surface pr-3 pl-8 text-[13px] transition-[border-color] duration-[120ms] placeholder:text-muted focus:border-border"
              />
            </div>
          ) : null}
          <AnimatePresence initial={false}>
            {adding ? (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.16 }} className="overflow-hidden px-2">
                <div className="space-y-2 rounded-2xl border border-border p-3">
                  <Textarea autoFocus value={newText} onChange={(e) => setNewText(e.target.value)} placeholder="Was soll sich der Bot merken?" className="min-h-20 text-[13px]" />
                  <div className="flex justify-end gap-1.5">
                    <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                      <X className="size-3.5" /> Abbrechen
                    </Button>
                    <Button size="sm" variant="primary" loading={busy} disabled={!newText.trim()} onClick={add}>
                      Merken
                    </Button>
                  </div>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
          {q.isLoading ? (
            <LoadingState />
          ) : list.length === 0 ? (
            term ? (
              <EmptyState icon={<Search />} text="Keine Erinnerung passt zu deiner Suche." />
            ) : adding ? null : (
              <EmptyState
                icon={<Brain />}
                text={scope === "bot" ? "Hier steht, was sich der Bot über dich und seine Arbeit merkt." : "Gemeinsame Erinnerungen kennen alle deine Bots."}
                action={addButton}
              />
            )
          ) : (
            <div className="space-y-0.5">
              <AnimatePresence initial={false}>
                {list.map((m) => (
                  <MemoryItem key={m.id} memory={m} onSaved={(u) => setList((l) => l.map((x) => (x.id === u.id ? u : x)))} onDeleted={(id) => setList((l) => l.filter((x) => x.id !== id))} />
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
