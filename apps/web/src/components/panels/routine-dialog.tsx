"use client";

import type { Routine } from "@bibubots/shared";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import { cn, errorMessage } from "@/lib/utils";

const CRON_PRESETS = [
  { cron: "0 8 * * 1-5", label: "Werktags 8 Uhr" },
  { cron: "0 7 * * *", label: "Täglich 7 Uhr" },
  { cron: "0 17 * * 5", label: "Freitags 17 Uhr" },
  { cron: "0 * * * *", label: "Stündlich" },
];

export function describeCron(cron: string) {
  const preset = CRON_PRESETS.find((p) => p.cron === cron);
  if (preset) return preset.label;
  const m = /^(\d+) (\d+) \* \* \*$/.exec(cron);
  if (m) return `Täglich ${m[2]!.padStart(2, "0")}:${m[1]!.padStart(2, "0")}`;
  return cron;
}

export function RoutineDialog({
  open,
  onOpenChange,
  botId,
  routine,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  botId: string;
  routine: Routine | null;
  onSaved: (r: Routine) => void;
}) {
  const [name, setName] = useState("");
  const [cron, setCron] = useState("0 8 * * 1-5");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);

  // Reset the form whenever the dialog opens (derived during render, no effect).
  const openKey = open ? (routine?.id ?? "new") : null;
  const [prevKey, setPrevKey] = useState<string | null>(null);
  if (prevKey !== openKey) {
    setPrevKey(openKey);
    if (openKey) {
      setName(routine?.name ?? "");
      setCron(routine?.cron ?? "0 8 * * 1-5");
      setPrompt(routine?.prompt ?? "");
    }
  }

  const save = async () => {
    setBusy(true);
    try {
      const r = routine
        ? await api.call("PATCH /api/routines/:id", { params: { id: routine.id }, body: { name, cron, prompt } })
        : await api.call("POST /api/routines", { body: { botId, name, cron, prompt, enabled: true } });
      onSaved(r);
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
      title={routine ? "Routine bearbeiten" : "Neue Routine"}
      footer={
        <Button variant="primary" loading={busy} disabled={!name.trim() || !cron.trim() || !prompt.trim()} onClick={save}>
          Speichern
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Morgenzusammenfassung" />
        </Field>
        <Field label="Zeitplan" hint={`${describeCron(cron)} · Cron: Minute Stunde Tag Monat Wochentag`}>
          <div className="mb-1 flex flex-wrap gap-1.5">
            {CRON_PRESETS.map((p) => (
              <button
                key={p.cron}
                aria-pressed={cron === p.cron}
                onClick={() => setCron(p.cron)}
                className={cn(
                  "h-8 rounded-full border px-3 text-[12.5px] font-medium transition-colors duration-[120ms] ease-out",
                  cron === p.cron ? "border-transparent bg-accent text-accent-fg" : "border-border text-muted hover:bg-hover hover:text-fg",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <Input value={cron} aria-label="Cron-Ausdruck" onChange={(e) => setCron(e.target.value)} className="font-mono text-[13px]" />
        </Field>
        <Field label="Aufgabe">
          <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} className="min-h-28" placeholder="Fasse die ungelesenen Mails von gestern zusammen und schick mir die wichtigsten drei." />
        </Field>
      </div>
    </Dialog>
  );
}
