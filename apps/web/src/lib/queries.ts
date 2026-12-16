"use client";

import type { Approval, Bot, RouteBody, Task } from "@bibubots/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useApp } from "@/store/app";
import { ApiError, api } from "./api";

export const qk = {
  templates: ["bot-templates"] as const,
  harness: ["harness"] as const,
  models: (harness: string) => ["models", harness] as const,
  tasks: (botId: string | undefined, status: "active" | "all") => ["tasks", botId ?? "all", status] as const,
  task: (id: string) => ["task", id] as const,
  approvals: (status: "pending" | "all") => ["approvals", status] as const,
  approval: (id: string) => ["approval", id] as const,
  memories: (botId: string | null) => ["memories", botId ?? "shared"] as const,
  routines: (botId: string) => ["routines", botId] as const,
  skills: (botId: string) => ["skills", botId] as const,
  screens: (botId: string) => ["screens", botId] as const,
  policyRules: ["policy-rules"] as const,
  adminUsers: ["admin", "users"] as const,
  adminSettings: ["admin", "settings"] as const,
  adminStatus: ["admin", "status"] as const,
};

export function useTemplates() {
  return useQuery({ queryKey: qk.templates, queryFn: () => api.call("GET /api/bot-templates"), staleTime: 5 * 60_000 });
}

export function useHarness() {
  return useQuery({ queryKey: qk.harness, queryFn: () => api.call("GET /api/harness"), staleTime: 60_000 });
}

export function useModels(harness: string | undefined) {
  return useQuery({
    queryKey: qk.models(harness ?? ""),
    queryFn: () => api.call("GET /api/harness/:id/models", { params: { id: harness! } }),
    enabled: !!harness,
    staleTime: 5 * 60_000,
  });
}

/** Ensures a task is known in the store (task cards may reference tasks not in bootstrap). */
export function useTask(taskId: string): Task | undefined {
  const task = useApp((s) => s.tasks[taskId]);
  const upsert = useApp((s) => s.upsertTask);
  const q = useQuery({
    queryKey: qk.task(taskId),
    queryFn: () => api.call("GET /api/tasks/:id", { params: { id: taskId } }),
    enabled: !task,
    staleTime: Infinity,
  });
  useEffect(() => {
    if (q.data && !task) upsert(q.data.task);
  }, [q.data, task, upsert]);
  return task ?? q.data?.task;
}

/** Ensures an approval is in the store (decided approvals are not part of bootstrap). */
export function useApproval(approvalId: string): Approval | undefined {
  const approval = useApp((s) => s.approvals[approvalId]);
  const upsert = useApp((s) => s.upsertApproval);
  const q = useQuery({
    queryKey: qk.approval(approvalId),
    queryFn: () => api.call("GET /api/approvals/:id", { params: { id: approvalId } }),
    enabled: !approval,
    staleTime: 60_000,
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });
  useEffect(() => {
    if (q.data && !approval) upsert(q.data);
  }, [q.data, approval, upsert]);
  return approval;
}

export function useUpdateBot() {
  const upsert = useApp((s) => s.upsertBot);
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: RouteBody<"PATCH /api/bots/:id"> }) =>
      api.call("PATCH /api/bots/:id", { params: { id }, body: patch }),
    onSuccess: (bot: Bot) => upsert(bot),
  });
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (key: readonly unknown[]) => qc.invalidateQueries({ queryKey: key });
}
