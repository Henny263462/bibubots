"use client";

import type { ServerEvent } from "@bibubots/shared";
import { partsText, useApp } from "@/store/app";
import { getDesktop } from "./desktop";
import { plainPreview } from "./utils";

/**
 * Local notifications for the Electron shell, where Web Push is unavailable.
 * Must be called with each ServerEvent *before* it is applied to the store,
 * so transitions (streaming → done, running → done, new pending approval) can be detected.
 */

type Navigate = (url: string) => void;

const notified = new Set<string>();
let permissionAsked = false;

function remember(key: string): boolean {
  if (notified.has(key)) return false;
  notified.add(key);
  if (notified.size > 500) notified.delete(notified.values().next().value as string);
  return true;
}

function appInForeground(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

function show(title: string, body: string, tag: string, url: string, navigate: Navigate) {
  if (typeof Notification === "undefined") return;
  const fire = () => {
    const n = new Notification(title, { body, tag, icon: "/icon.svg", silent: false });
    n.onclick = () => {
      window.focus();
      navigate(url);
      n.close();
    };
  };
  if (Notification.permission === "granted") fire();
  else if (Notification.permission === "default" && !permissionAsked) {
    permissionAsked = true;
    void Notification.requestPermission().then((p) => p === "granted" && fire());
  }
}

export function desktopNotify(e: ServerEvent, navigate: Navigate): void {
  if (!getDesktop() || typeof document === "undefined") return;
  const st = useApp.getState();
  const prefs = st.settings?.notifications;
  if (!prefs) return;

  switch (e.type) {
    case "message.created":
    case "message.updated": {
      const m = e.message;
      if (m.author.kind !== "bot" || m.status !== "done" || !prefs.botMessages) return;
      const prev = st.messages[m.id];
      if (prev?.status === "done" && e.type === "message.updated") return; // edit/reaction, not a new answer
      const conv = st.conversations[m.conversationId];
      if (!conv || conv.settings.muted) return;
      if (st.activeConversationId === m.conversationId && appInForeground()) return;
      const text = plainPreview(partsText(m.parts), 180);
      if (!text) return; // tool-only or empty
      if (!remember(`msg:${m.id}`)) return;
      const bot = m.author.id ? st.bots[m.author.id] : undefined;
      const title = conv.kind === "group" ? `${bot?.name ?? "Bot"} in ${conv.title}` : (bot?.name ?? conv.title);
      show(title, text, `conv-${conv.id}`, `/c/${encodeURIComponent(conv.id)}`, navigate);
      return;
    }
    case "approval.updated": {
      const a = e.approval;
      if (a.status !== "pending" || !prefs.approvals) return;
      if (st.approvals[a.id]?.status === "pending") return; // already known
      if (!remember(`appr:${a.id}`)) return;
      const bot = st.bots[a.botId];
      const url = a.conversationId ? `/c/${encodeURIComponent(a.conversationId)}` : "/approvals";
      show(`${bot?.name ?? "Ein Bot"} braucht deine Freigabe`, a.summary, `approval-${a.id}`, url, navigate);
      return;
    }
    case "task.updated": {
      const t = e.task;
      if ((t.status !== "done" && t.status !== "error") || !prefs.taskDone) return;
      const prevStatus = st.tasks[t.id]?.status;
      if (prevStatus === "done" || prevStatus === "error") return;
      if (!remember(`task:${t.id}:${t.status}`)) return;
      const bot = st.bots[t.botId];
      const title = t.status === "done" ? `Auftrag erledigt: ${t.title}` : `Auftrag fehlgeschlagen: ${t.title}`;
      const body = (t.result ? plainPreview(t.result, 180) : "") || (bot ? `${bot.name} ist fertig.` : "");
      const url = t.conversationId ? `/c/${encodeURIComponent(t.conversationId)}` : "/";
      show(title, body, `task-${t.id}`, url, navigate);
      return;
    }
    default:
      return;
  }
}
