"use client";

import type { Skill } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage } from "@/lib/utils";
import { EmptyState, HoverActions, ListRow, LoadingState, RowIcon, TabToolbar, ToolbarHint } from "./panel-ui";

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
  // Reset the form whenever the dialog opens (derived during render, no effect).
  const openKey = open ? (skill?.id ?? "new") : null;
  const [prevKey, setPrevKey] = useState<string | null>(null);
  if (prevKey !== openKey) {
    setPrevKey(openKey);
    if (openKey) {
      setName(skill?.name ?? "");
      setDescription(skill?.description ?? "");
      setBody(skill?.body ?? "");
    }
  }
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
  const list = q.data ?? [];

  const edit = (s: Skill | null) => {
    setEditing(s);
    setOpen(true);
  };

  const remove = async (s: Skill) => {
    try {
      await api.call("DELETE /api/skills/:id", { params: { id: s.id } });
      setList((l) => l.filter((x) => x.id !== s.id));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="flex h-full flex-col">
      {list.length ? (
        <TabToolbar
          className="mx-auto w-full max-w-[760px]"
          action={
            <Button size="sm" variant="outline" onClick={() => edit(null)}>
              <Plus className="size-3.5" /> Neuer Skill
            </Button>
          }
        >
          <ToolbarHint>Abläufe, die der Bot beherrscht</ToolbarHint>
        </TabToolbar>
      ) : null}
      <div className="scroll-area min-h-0 flex-1 px-2 pb-4">
        <div className="mx-auto w-full max-w-[760px]">
          {q.isLoading ? (
            <LoadingState />
          ) : list.length === 0 ? (
            <EmptyState
              icon={<Sparkles />}
              text="Skills sind wiederverwendbare Abläufe, die der Bot bei passender Gelegenheit nutzt."
              action={
                <Button size="sm" variant="primary" onClick={() => edit(null)}>
                  <Plus className="size-3.5" /> Skill anlegen
                </Button>
              }
            />
          ) : (
            <div className="space-y-0.5">
              {list.map((s) => (
                <ListRow
                  key={s.id}
                  onClick={() => edit(s)}
                  leading={
                    <RowIcon>
                      <Sparkles />
                    </RowIcon>
                  }
                  title={s.name}
                  subtitle={s.description}
                  trailing={
                    <HoverActions>
                      <IconButton label="Löschen" size="sm" className="hover:text-danger" onClick={() => remove(s)}>
                        <Trash2 />
                      </IconButton>
                    </HoverActions>
                  }
                />
              ))}
            </div>
          )}
        </div>
      </div>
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
