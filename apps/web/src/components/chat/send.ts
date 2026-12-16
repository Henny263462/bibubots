"use client";

import type { Message, MessagePart, RouteBody } from "@bibubots/shared";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { errorMessage, localId } from "@/lib/utils";
import { useApp } from "@/store/app";

type SendBody = RouteBody<"POST /api/conversations/:id/messages">;

const payloads = new Map<string, { conversationId: string; body: SendBody }>();

async function deliver(id: string) {
  const p = payloads.get(id);
  if (!p) return;
  try {
    const real = await api.call("POST /api/conversations/:id/messages", { params: { id: p.conversationId }, body: p.body });
    payloads.delete(id);
    useApp.getState().resolveOptimistic(id, real);
  } catch (err) {
    useApp.getState().resolveOptimistic(id, null);
    toast.error(`Nachricht nicht gesendet: ${errorMessage(err)}`);
  }
}

/** Optimistically add a user message and send it. */
export function sendMessage(
  conversationId: string,
  input: { text: string; attachments: { id: string; name: string; mime: string; size: number }[]; replyToId?: string | null; mentions: string[] },
) {
  const st = useApp.getState();
  const me = st.user;
  if (!me) return;
  const parts: MessagePart[] = [
    ...input.attachments.map((a) => ({ type: "attachment" as const, attachmentId: a.id, name: a.name, mime: a.mime, size: a.size })),
    ...(input.text ? [{ type: "text" as const, text: input.text }] : []),
  ];
  const msg: Message = {
    id: localId("local"),
    conversationId,
    taskId: null,
    author: { kind: "user", id: me.id },
    replyToId: input.replyToId ?? null,
    parts,
    reactions: [],
    status: "done",
    createdAt: new Date().toISOString(),
  };
  payloads.set(msg.id, {
    conversationId,
    body: {
      text: input.text,
      attachmentIds: input.attachments.map((a) => a.id),
      replyToId: input.replyToId ?? undefined,
      mentions: input.mentions,
    },
  });
  st.addOptimistic(msg);
  void deliver(msg.id);
}

export function retrySend(localMessageId: string) {
  if (!payloads.has(localMessageId)) return;
  useApp.setState((s) => ({ outbox: { ...s.outbox, [localMessageId]: "sending" } }));
  void deliver(localMessageId);
}
