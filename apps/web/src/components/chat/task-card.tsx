"use client";

import type { Task } from "@bibubots/shared";
import { Ban, Check, ChevronRight, Clock, Hourglass, X } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { TASK_STATUS_LABEL } from "@/lib/labels";
import { useTask } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { cn, formatDuration } from "@/lib/utils";
import { useApp } from "@/store/app";

export function harnessLabel(id: string) {
  return useApp.getState().instance?.harnesses.find((h) => h.id === id)?.label ?? id;
}

export function TaskStatusIcon({ status, className }: { status: Task["status"]; className?: string }) {
  const base = cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full [&_svg]:size-4", className);
  switch (status) {
    case "running":
      return (
        <span className={cn(base, "bg-surface-2")}>
          <Spinner />
        </span>
      );
    case "queued":
      return (
        <span className={cn(base, "bg-surface-2 text-muted")}>
          <Clock />
        </span>
      );
    case "waiting":
      return (
        <span className={cn(base, "bg-warning/14 text-warning")}>
          <Hourglass />
        </span>
      );
    case "done":
      return (
        <span className={cn(base, "bg-success/12 text-success")}>
          <Check />
        </span>
      );
    case "error":
      return (
        <span className={cn(base, "bg-danger/12 text-danger")}>
          <X />
        </span>
      );
    case "cancelled":
      return (
        <span className={cn(base, "bg-surface-2 text-muted")}>
          <Ban />
        </span>
      );
  }
}

export function useTaskElapsed(task: Task | undefined) {
  const active = !!task && (task.status === "running" || task.status === "waiting");
  const now = useNow(active, 1000);
  if (!task?.startedAt) return null;
  const end = task.endedAt ? Date.parse(task.endedAt) : now;
  return formatDuration(end - Date.parse(task.startedAt));
}

export function TaskCard({ taskId }: { taskId: string }) {
  const task = useTask(taskId);
  const openTask = useApp((s) => s.openTask);
  const elapsed = useTaskElapsed(task);

  if (!task) {
    return <div className="h-[60px] w-full max-w-md animate-pulse rounded-2xl border border-border bg-surface" />;
  }
  const meta = [harnessLabel(task.harness), task.model, elapsed].filter(Boolean).join(" · ");
  return (
    <button
      onClick={() => openTask(task.id)}
      className="group/task flex w-full max-w-md items-center gap-3 rounded-2xl border border-border bg-bg px-3 py-2.5 text-left transition-colors duration-[120ms] hover:bg-hover"
    >
      <TaskStatusIcon status={task.status} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-medium">{task.title}</div>
        <div className="truncate text-[12px] text-muted">
          {TASK_STATUS_LABEL[task.status]} · {meta}
        </div>
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted transition-transform duration-[120ms] group-hover/task:translate-x-0.5" />
    </button>
  );
}
