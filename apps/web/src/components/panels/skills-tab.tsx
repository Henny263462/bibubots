"use client";

import type { Skill } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage } from "@/lib/utils";

function SkillDialog({
  open,
  onOpenChange,
  botId,
  skill,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  botId: string;
  skill: Skill | null;
  onSaved: (s: Skill) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(skill?.name ?? "");
    setDescription(skill?.description ?? "");
    setBody(skill?.body ?? "");
  }, [open, skill]);
  const validName = /^[a-z0-9-]{1,64}$/.test(name);

  const save = async () => {
    setBusy(true);
    try {
      const s = skill
        ? await api.call("PATCH /api/skills/:id", { params: { id: skill.id }, body: { description, body } })
        : await api.call("POST /api/skills", { body: { botId, name, description, body } });
      onSaved(s);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={skill ? skill.name : "Neuer Skill"}
      description="Ein wiederverwendbarer Ablauf im SKILL.md-Format."
      className="max-w-2xl"
      footer={
        <Button variant="primary" loading={busy} disabled={!validName || !description.trim() || !body.trim()} onClick={save}>
          Speichern
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Name" hint="Kleinbuchstaben, Ziffern und Bindestriche, z. B. rechnungen-ablegen">
          <Input value={name} disabled={!!skill} onChange={(e) => setName(e.target.value.toLowerCase())} className="font-mono text-[13px]" />
        </Field>
        <Field label="Beschreibung" hint="Wann soll der Bot diesen Skill nutzen?">
          <Input value={description} maxLength={1024} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label="Inhalt (Markdown)">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="min-h-64 font-mono text-[12.5px]" />
        </Field>
      </div>
    </Dialog>
  );
}

export function SkillsTab({ botId }: { botId: string }) {
  const qc = useQueryClient();
  const key = qk.skills(botId);
  const q = useQuery({ queryKey: key, queryFn: () => api.call("GET /api/skills", { query: { botId } }) });
  const [editing, setEditing] = useState<Skill | null>(null);
  const [open, setOpen] = useState(false);
  const setList = (fn: (l: Skill[]) => Skill[]) => qc.setQueryData<Skill[]>(key, (old) => fn(old ?? []));

  const remove = async (s: Skill) => {
    try {
      await api.call("DELETE /api/skills/:id", { params: { id: s.id } });
      setList((l) => l.filter((x) => x.id !== s.id));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="scroll-area h-full space-y-1 px-2 py-3">
      <div className="flex items-center justify-between px-2 pb-1">
        <span className="text-[12.5px] text-muted">Abläufe, die dieser Bot beherrscht</span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <Plus className="size-3.5" /> Neu
        </Button>
      </div>
      {q.isLoading ? (
        <div className="flex justify-center py-10 text-muted">
          <Spinner className="size-5" />
        </div>
      ) : (q.data ?? []).length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-[13px] text-muted">
          <Sparkles className="size-5" />
          Noch keine Skills.
        </div>
      ) : (
        (q.data ?? []).map((s) => (
          <div key={s.id} className="group/s flex items-center gap-1 rounded-2xl hover:bg-hover">
            <button
              onClick={() => {
                setEditing(s);
                setOpen(true);
              }}
              className="flex min-w-0 flex-1 items-center gap-3 px-2.5 py-2.5 text-left"
            >
              <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-xl bg-surface-2">
                <Sparkles className="size-3.5 text-muted" />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-mono text-[12.5px] font-medium">{s.name}</span>
                <span className="block truncate text-[12px] text-muted">{s.description}</span>
              </span>
            </button>
            <IconButton label="Löschen" size="sm" className="mr-1.5 opacity-0 group-hover/s:opacity-100 hover:text-danger" onClick={() => remove(s)}>
              <Trash2 />
            </IconButton>
          </div>
        ))
      )}
      <SkillDialog
        open={open}
        onOpenChange={setOpen}
        botId={botId}
        skill={editing}
        onSaved={(s) => setList((l) => (l.some((x) => x.id === s.id) ? l.map((x) => (x.id === s.id ? s : x)) : [s, ...l]))}
      />
    </div>
  );
}
