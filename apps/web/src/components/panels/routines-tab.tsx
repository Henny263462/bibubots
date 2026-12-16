"use client";

import type { Routine } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage, formatDateTime, formatRelative } from "@/lib/utils";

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

function RoutineDialog({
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

  useEffect(() => {
    if (!open) return;
    setName(routine?.name ?? "");
    setCron(routine?.cron ?? "0 8 * * 1-5");
    setPrompt(routine?.prompt ?? "");
  }, [open, routine]);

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
        <Field label="Zeitplan (Cron)" hint={`${describeCron(cron)} · Minute Stunde Tag Monat Wochentag`}>
          <Input value={cron} onChange={(e) => setCron(e.target.value)} className="font-mono text-[13px]" />
          <div className="mt-1 flex flex-wrap gap-1">
            {CRON_PRESETS.map((p) => (
              <button key={p.cron} onClick={() => setCron(p.cron)} className="h-6 rounded-full border border-border px-2 text-[11.5px] text-muted hover:bg-hover hover:text-fg">
                {p.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Aufgabe">
          <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} className="min-h-28" placeholder="Fasse die ungelesenen Mails von gestern zusammen und schick mir die wichtigsten drei." />
        </Field>
      </div>
    </Dialog>
  );
}

export function RoutinesTab({ botId }: { botId: string }) {
  const qc = useQueryClient();
  const key = qk.routines(botId);
  const q = useQuery({ queryKey: key, queryFn: () => api.call("GET /api/routines", { query: { botId } }) });
  const [editing, setEditing] = useState<Routine | null>(null);
  const [open, setOpen] = useState(false);
  const setList = (fn: (l: Routine[]) => Routine[]) => qc.setQueryData<Routine[]>(key, (old) => fn(old ?? []));

  const patch = async (r: Routine, body: Partial<Pick<Routine, "enabled">>) => {
    setList((l) => l.map((x) => (x.id === r.id ? { ...x, ...body } : x)));
    try {
      const u = await api.call("PATCH /api/routines/:id", { params: { id: r.id }, body });
      setList((l) => l.map((x) => (x.id === u.id ? u : x)));
    } catch (err) {
      setList((l) => l.map((x) => (x.id === r.id ? r : x)));
      toast.error(errorMessage(err));
    }
  };
  const run = async (r: Routine) => {
    try {
      await api.call("POST /api/routines/:id/run", { params: { id: r.id } });
      toast.success(`„${r.name}“ wird ausgeführt.`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const remove = async (r: Routine) => {
    try {
      await api.call("DELETE /api/routines/:id", { params: { id: r.id } });
      setList((l) => l.filter((x) => x.id !== r.id));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="scroll-area h-full space-y-2 px-4 py-3">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] text-muted">Zeitgesteuerte Aufgaben dieses Bots</span>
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
          <CalendarClock className="size-5" />
          Noch keine Routinen.
        </div>
      ) : (
        (q.data ?? []).map((r) => (
          <div key={r.id} className="group/r rounded-2xl border border-border p-3">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{r.name}</span>
              <Switch checked={r.enabled} onCheckedChange={(enabled) => patch(r, { enabled })} />
            </div>
            <div className="mt-0.5 text-[12px] text-muted">
              {describeCron(r.cron)}
              {r.enabled && r.nextRunAt ? ` · nächste ${formatRelative(r.nextRunAt)}` : ""}
            </div>
            <p className="mt-1.5 line-clamp-2 text-[12.5px] text-muted">{r.prompt}</p>
            <div className="mt-2 flex items-center gap-0.5">
              <span className="mr-auto text-[11px] text-muted">{r.lastRunAt ? `Zuletzt ${formatDateTime(r.lastRunAt)}` : "Noch nie gelaufen"}</span>
              <IconButton label="Jetzt ausführen" size="sm" onClick={() => run(r)}>
                <Play />
              </IconButton>
              <IconButton
                label="Bearbeiten"
                size="sm"
                onClick={() => {
                  setEditing(r);
                  setOpen(true);
                }}
              >
                <Pencil />
              </IconButton>
              <IconButton label="Löschen" size="sm" onClick={() => remove(r)} className="hover:text-danger">
                <Trash2 />
              </IconButton>
            </div>
          </div>
        ))
      )}
      <RoutineDialog
        open={open}
        onOpenChange={setOpen}
        botId={botId}
        routine={editing}
        onSaved={(r) => setList((l) => (l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [r, ...l]))}
      />
    </div>
  );
}
