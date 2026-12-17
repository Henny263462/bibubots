"use client";

import type { Skill } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { putSkill } from "./ext-queries";

const ALL = "__all__";

/** PATCH /api/skills/:id (description, body, enabled). */
export async function patchSkill(id: string, body: { description?: string; body?: string; enabled?: boolean }): Promise<Skill> {
  return api.call("PATCH /api/skills/:id", { params: { id }, body });
}

/** Create or edit a skill (SKILL.md: name, description, body). Imported skills keep their files. */
export function SkillEditor({ open, onOpenChange, skill }: { open: boolean; onOpenChange: (v: boolean) => void; skill: Skill | null }) {
  const qc = useQueryClient();
  const bots = useApp(useShallow((s) => Object.values(s.bots).filter((b) => !b.archivedAt)));
  const botOptions = useMemo(
    () => [{ value: ALL, label: "Alle Bots" }, ...[...bots].sort((a, b) => a.name.localeCompare(b.name, "de")).map((b) => ({ value: b.id, label: b.name }))],
    [bots],
  );
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [botId, setBotId] = useState(ALL);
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
      setBotId(skill?.botId ?? ALL);
    }
  }
  const validName = /^[a-z0-9-]{1,64}$/.test(name);
  const files = skill ? Object.keys(skill.files ?? {}) : [];

  const save = async () => {
    setBusy(true);
    try {
      const s = skill
        ? await patchSkill(skill.id, { description, body })
        : await api.call("POST /api/skills", { body: { botId: botId === ALL ? null : botId, name, description, body } });
      putSkill(qc, s);
      void qc.invalidateQueries({ queryKey: ["skills"] });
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
      description="Ein wiederverwendbarer Ablauf im SKILL.md-Format. Bots lesen ihn, wenn die Beschreibung passt."
      className="max-w-2xl"
      footer={
        <Button variant="primary" loading={busy} disabled={!validName || !description.trim() || !body.trim()} onClick={() => void save()}>
          Speichern
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" hint={skill ? "Der Name lässt sich nicht ändern." : "Kleinbuchstaben, Ziffern, Bindestriche"}>
            <Input value={name} disabled={!!skill} onChange={(e) => setName(e.target.value.toLowerCase())} className="font-mono text-[13px]" placeholder="rechnungen-ablegen" />
          </Field>
          <Field label="Für">
            <Select value={botId} onValueChange={setBotId} options={botOptions} disabled={!!skill} />
          </Field>
        </div>
        <Field label="Beschreibung" hint="Wann soll der Bot diesen Skill nutzen?">
          <Input value={description} maxLength={1024} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label="Inhalt (Markdown)">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} spellCheck={false} className="min-h-64 font-mono text-[12.5px]" />
        </Field>
        {files.length ? (
          <div>
            <div className="mb-1.5 text-[13px] font-medium">Weitere Dateien</div>
            <div className="flex flex-wrap gap-1.5">
              {files.map((f) => (
                <span key={f} className="rounded-lg bg-surface px-2 py-1 font-mono text-[11.5px] text-muted">
                  {f}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
