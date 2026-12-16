"use client";

import type { Task } from "@bibubots/shared";
import { useQuery } from "@tanstack/react-query";
import { ListTodo, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { harnessLabel, TaskStatusIcon, useTaskElapsed } from "@/components/chat/task-card";
import { IconButton } from "@/components/ui/icon-button";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { TASK_STATUS_LABEL } from "@/lib/labels";
import { qk } from "@/lib/queries";
import { errorMessage, formatListTime } from "@/lib/utils";
import { useApp } from "@/store/app";

function TaskRow({ task }: { task: Task }) {
  const live = useApp((s) => s.tasks[task.id]) ?? task;
  const openTask = useApp((s) => s.openTask);
  const elapsed = useTaskElapsed(live);
  const active = live.status === "running" || live.status === "queued" || live.status === "waiting";
  const cancel = async () => {
    try {
      useApp.getState().upsertTask(await api.call("POST /api/tasks/:id/cancel", { params: { id: live.id } }));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  return (
    <div className="group/t flex items-center gap-1 rounded-2xl hover:bg-hover">
      <button onClick={() => openTask(live.id)} className="flex min-w-0 flex-1 items-center gap-3 px-2.5 py-2.5 text-left">
        <TaskStatusIcon status={live.status} className="size-7" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium">{live.title}</span>
          <span className="block truncate text-[12px] text-muted">
            {TASK_STATUS_LABEL[live.status]} · {harnessLabel(live.harness)} · {elapsed ?? formatListTime(live.createdAt)}
          </span>
        </span>
      </button>
      {active ? (
        <IconButton label="Abbrechen" size="sm" className="mr-1.5 opacity-0 group-hover/t:opacity-100" onClick={cancel}>
          <Square className="!size-3 fill-current" />
        </IconButton>
      ) : null}
    </div>
  );
}

export function TasksTab({ botId }: { botId: string }) {
  const [filter, setFilter] = useState<"active" | "all">("all");
  const upsertTask = useApp((s) => s.upsertTask);
  const q = useQuery({ queryKey: qk.tasks(botId, filter), queryFn: () => api.call("GET /api/tasks", { query: { botId, status: filter } }) });
  useEffect(() => {
    q.data?.forEach((t) => {
      if (!useApp.getState().tasks[t.id]) upsertTask(t);
    });
  }, [q.data, upsertTask]);
  const list = [...(q.data ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  return (
    <div className="scroll-area h-full px-2 py-3">
      <div className="mb-2 px-2">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Alle" },
            { value: "active", label: "Aktiv" },
          ]}
        />
      </div>
      {q.isLoading ? (
        <div className="flex justify-center py-10 text-muted">
          <Spinner className="size-5" />
        </div>
      ) : list.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-[13px] text-muted">
          <ListTodo className="size-5" />
          {filter === "active" ? "Gerade läuft kein Auftrag." : "Noch keine Aufträge."}
        </div>
      ) : (
        list.map((t) => <TaskRow key={t.id} task={t} />)
      )}
    </div>
  );
}
