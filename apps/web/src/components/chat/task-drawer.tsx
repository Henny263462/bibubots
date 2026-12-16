"use client";

import type { Message } from "@bibubots/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, ChevronRight, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { TASK_STATUS_LABEL } from "@/lib/labels";
import { qk } from "@/lib/queries";
import { cn, errorMessage, formatDateTime } from "@/lib/utils";
import { useApp } from "@/store/app";
import { Markdown } from "./markdown";
import { MessageBody } from "./message-item";
import { harnessLabel, TaskStatusIcon, useTaskElapsed } from "./task-card";

function Transcript({ taskId }: { taskId: string }) {
  const ids = useApp((s) => s.taskMessages[taskId]);
  const messages = useApp(useShallow((s) => (ids ?? []).map((id) => s.messages[id]).filter((m): m is Message => !!m)));
  const endRef = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];
  const lastLen = last ? JSON.stringify(last.parts).length : 0;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastLen]);

  if (!ids) return null;
  if (!messages.length) return <div className="py-6 text-center text-[13px] text-muted">Noch kein Verlauf.</div>;
  return (
    <div className="flex flex-col gap-4">
      {messages.map((m) =>
        m.author.kind === "user" || m.author.kind === "system" ? (
          <div key={m.id} className="rounded-2xl bg-surface px-3.5 py-2.5 text-[13px]">
            <div className="mb-1 text-[11px] font-medium tracking-wide text-muted uppercase">{m.author.kind === "user" ? "Du" : "System"}</div>
            <MessageBody message={m} variant="plain" />
          </div>
        ) : (
          <MessageBody key={m.id} message={m} variant="plain" />
        ),
      )}
      <div ref={endRef} />
    </div>
  );
}

export function TaskDrawer() {
  const taskId = useApp((s) => s.taskDrawerId);
  const openTask = useApp((s) => s.openTask);
  const task = useApp((s) => (taskId ? s.tasks[taskId] : undefined));
  const setTaskMessages = useApp((s) => s.setTaskMessages);
  const upsertTask = useApp((s) => s.upsertTask);
  const [promptOpen, setPromptOpen] = useState(false);
  const [text, setText] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [sending, setSending] = useState(false);
  const elapsed = useTaskElapsed(task);

  const q = useQuery({
    queryKey: qk.task(taskId ?? ""),
    queryFn: () => api.call("GET /api/tasks/:id", { params: { id: taskId! } }),
    enabled: !!taskId,
    staleTime: 0,
  });

  useEffect(() => {
    if (!q.data || !taskId) return;
    upsertTask(q.data.task);
    setTaskMessages(taskId, q.data.messages);
  }, [q.data, taskId, setTaskMessages, upsertTask]);

  useEffect(() => {
    setPromptOpen(false);
    setText("");
  }, [taskId]);

  const active = task && (task.status === "running" || task.status === "queued" || task.status === "waiting");

  const cancel = async () => {
    if (!task) return;
    setCancelling(true);
    try {
      upsertTask(await api.call("POST /api/tasks/:id/cancel", { params: { id: task.id } }));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setCancelling(false);
    }
  };

  const send = async () => {
    if (!task || !text.trim()) return;
    setSending(true);
    try {
      await api.call("POST /api/tasks/:id/message", { params: { id: task.id }, body: { text: text.trim() } });
      setText("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={!!taskId} onOpenChange={(v) => !v && openTask(null)} title={task?.title ?? "Auftrag"}>
      {!task ? (
        <div className="flex h-full items-center justify-center text-muted">
          <Spinner className="size-5" />
        </div>
      ) : (
        <div className="flex h-full flex-col">
          <div className="scroll-area min-h-0 flex-1 px-5 py-4">
            <div className="flex items-center gap-3">
              <TaskStatusIcon status={task.status} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px]">
                  <Badge tone={task.status === "done" ? "success" : task.status === "error" ? "danger" : task.status === "waiting" ? "warning" : "neutral"}>
                    {TASK_STATUS_LABEL[task.status]}
                  </Badge>
                  {elapsed ? <span className="text-muted tabular-nums">{elapsed}</span> : null}
                </div>
                <div className="mt-0.5 truncate text-[12px] text-muted">
                  {harnessLabel(task.harness)} · {task.model}
                  {task.effort ? ` · ${task.effort}` : ""} · gestartet {formatDateTime(task.createdAt)}
                </div>
              </div>
              <BotAvatar botId={task.botId} size={28} />
            </div>

            <button onClick={() => setPromptOpen((v) => !v)} className="mt-4 inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-fg">
              <ChevronRight className={cn("size-3.5 transition-transform duration-[160ms]", promptOpen && "rotate-90")} />
              Auftrag
            </button>
            {promptOpen ? <div className="selectable mt-2 rounded-2xl bg-surface px-3.5 py-3 text-[13px] whitespace-pre-wrap">{task.prompt}</div> : null}

            <div className="mt-5">{q.isLoading ? <Spinner className="mx-auto size-4" /> : <Transcript taskId={task.id} />}</div>

            {task.result ? (
              <div className="mt-5 rounded-2xl border border-border p-4">
                <div className="mb-2 text-[11px] font-medium tracking-wide text-muted uppercase">Ergebnis</div>
                <Markdown text={task.result} />
              </div>
            ) : null}
          </div>

          {active ? (
            <div className="shrink-0 border-t border-border p-3">
              <div className="flex items-end gap-2 rounded-3xl border border-border bg-surface p-1.5 pl-4 focus-within:bg-bg">
                <textarea
                  rows={1}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  placeholder="Hinweis an den Auftrag …"
                  className="max-h-40 min-h-9 flex-1 resize-none bg-transparent py-2 text-[14px]"
                />
                <Button variant="primary" size="icon" disabled={!text.trim()} loading={sending} onClick={send} aria-label="Senden">
                  {!sending ? <ArrowUp className="size-4" /> : null}
                </Button>
              </div>
              <div className="mt-2 flex justify-end">
                <Button variant="danger-ghost" size="sm" loading={cancelling} onClick={cancel}>
                  {!cancelling ? <Square className="size-3 fill-current" /> : null} Auftrag abbrechen
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Sheet>
  );
}
