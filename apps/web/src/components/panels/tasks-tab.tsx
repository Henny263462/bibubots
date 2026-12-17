"use client";

import type { Task } from "@bibubots/shared";
import { useQuery } from "@tanstack/react-query";
import { ListTodo, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { harnessLabel, TaskStatusIcon, useTaskElapsed } from "@/components/chat/task-card";
import { IconButton } from "@/components/ui/icon-button";
import { Segmented } from "@/components/ui/segmented";
import { api } from "@/lib/api";
import { TASK_STATUS_LABEL } from "@/lib/labels";
import { qk } from "@/lib/queries";
import { errorMessage, formatListTime } from "@/lib/utils";
import { useApp } from "@/store/app";
import { EmptyState, HoverActions, ListRow, LoadingState, TabToolbar, ToolbarHint } from "./panel-ui";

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
    <ListRow
      onClick={() => openTask(live.id)}
      leading={<TaskStatusIcon status={live.status} className="size-8" />}
      title={live.title}
      subtitle={`${TASK_STATUS_LABEL[live.status]} · ${harnessLabel(live.harness)} · ${elapsed ?? formatListTime(live.createdAt)}`}
      trailing={
        active ? (
          <HoverActions>
            <IconButton label="Abbrechen" size="sm" onClick={cancel}>
              <Square className="!size-3 fill-current" />
            </IconButton>
          </HoverActions>
        ) : null
      }
    />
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
    <div className="flex h-full flex-col">
      <TabToolbar>
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Alle" },
            { value: "active", label: "Aktiv" },
          ]}
        />
        {list.length ? <ToolbarHint>{list.length === 1 ? "1 Auftrag" : `${list.length} Aufträge`}</ToolbarHint> : null}
      </TabToolbar>
      <div className="scroll-area min-h-0 flex-1 px-2 pb-4">
        {q.isLoading ? (
          <LoadingState />
        ) : list.length === 0 ? (
          <EmptyState
            icon={<ListTodo />}
            text={filter === "active" ? "Gerade läuft kein Auftrag." : "Längere Arbeiten des Bots erscheinen hier."}
          />
        ) : (
          <div className="space-y-0.5">
            {list.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
