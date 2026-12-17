"use client";

import type { Routine } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Play, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage, formatRelative } from "@/lib/utils";
import { EmptyState, HoverActions, ListRow, LoadingState, RowIcon, TabToolbar, ToolbarHint } from "./panel-ui";
import { describeCron, RoutineDialog } from "./routine-dialog";

export { describeCron } from "./routine-dialog";

export function RoutinesTab({ botId }: { botId: string }) {
  const qc = useQueryClient();
  const key = qk.routines(botId);
  const q = useQuery({ queryKey: key, queryFn: () => api.call("GET /api/routines", { query: { botId } }) });
  const [editing, setEditing] = useState<Routine | null>(null);
  const [open, setOpen] = useState(false);
  const setList = (fn: (l: Routine[]) => Routine[]) => qc.setQueryData<Routine[]>(key, (old) => fn(old ?? []));
  const list = q.data ?? [];

  const edit = (r: Routine | null) => {
    setEditing(r);
    setOpen(true);
  };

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

  const newButton = (
    <Button size="sm" variant="outline" onClick={() => edit(null)}>
      <Plus className="size-3.5" /> Neue Routine
    </Button>
  );

  return (
    <div className="flex h-full flex-col">
      {list.length ? (
        <TabToolbar className="mx-auto w-full max-w-[760px]" action={newButton}>
          <ToolbarHint>Zeitgesteuerte Aufgaben</ToolbarHint>
        </TabToolbar>
      ) : null}
      <div className="scroll-area min-h-0 flex-1 px-2 pb-4">
        <div className="mx-auto w-full max-w-[760px]">
          {q.isLoading ? (
            <LoadingState />
          ) : list.length === 0 ? (
            <EmptyState
              icon={<CalendarClock />}
              text="Routinen lassen den Bot Aufgaben zu festen Zeiten erledigen, etwa jeden Morgen die Post zusammenfassen."
              action={
                <Button size="sm" variant="primary" onClick={() => edit(null)}>
                  <Plus className="size-3.5" /> Routine anlegen
                </Button>
              }
            />
          ) : (
            <div className="space-y-0.5">
              {list.map((r) => (
                <ListRow
                  key={r.id}
                  onClick={() => edit(r)}
                  leading={
                    <RowIcon>
                      <CalendarClock />
                    </RowIcon>
                  }
                  title={r.name}
                  subtitle={`${describeCron(r.cron)}${r.enabled && r.nextRunAt ? ` · nächste ${formatRelative(r.nextRunAt)}` : r.enabled ? "" : " · pausiert"}`}
                  trailing={
                    <>
                      <HoverActions>
                        <IconButton label="Jetzt ausführen" size="sm" onClick={() => run(r)}>
                          <Play />
                        </IconButton>
                        <IconButton label="Löschen" size="sm" onClick={() => remove(r)} className="hover:text-danger">
                          <Trash2 />
                        </IconButton>
                      </HoverActions>
                      <Switch aria-label={r.enabled ? "Pausieren" : "Aktivieren"} checked={r.enabled} onCheckedChange={(enabled) => patch(r, { enabled })} className="ml-1" />
                    </>
                  }
                />
              ))}
            </div>
          )}
        </div>
      </div>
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
