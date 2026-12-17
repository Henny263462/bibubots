"use client";

import { createSocket, type Socket } from "@bibubots/api-client";
import type { Approval, Screen, ServerEvent, Task } from "@bibubots/shared";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { api, isUnauthorized, wsUrl } from "@/lib/api";
import { getDesktop } from "@/lib/desktop";
import { desktopNotify } from "@/lib/desktop-notify";
import { trackStepTiming } from "@/lib/step-timing";
import { onHarnessInstallEvent } from "@/components/settings/harnesses/install-store";
import { applyTheme } from "@/lib/theme";
import { useApp } from "./app";

let socket: Socket | null = null;
export const getSocket = () => socket;

function upsertList<T extends { id: string }>(old: T[] | undefined, item: T): T[] | undefined {
  if (!old) return old;
  const i = old.findIndex((x) => x.id === item.id);
  if (i === -1) return [item, ...old];
  const next = old.slice();
  next[i] = item;
  return next;
}

function syncQueries(qc: QueryClient, e: ServerEvent) {
  switch (e.type) {
    case "task.updated":
      qc.setQueriesData<Task[]>({ queryKey: ["tasks"] }, (old) => upsertList(old, e.task));
      return;
    case "approval.updated":
      qc.setQueriesData<Approval[]>({ queryKey: ["approvals"] }, (old) => upsertList(old, e.approval));
      return;
    case "routine.updated":
      void qc.invalidateQueries({ queryKey: ["routines", e.routine.botId] });
      return;
    case "screen.updated":
      qc.setQueriesData<Screen[]>({ queryKey: ["screens", e.screen.botId] }, (old) => upsertList(old, e.screen));
      return;
    case "screen.deleted":
      qc.setQueriesData<Screen[]>({ queryKey: ["screens", e.botId] }, (old) => old?.filter((s) => s.id !== e.screenId));
      return;
    case "toast": {
      const fn = e.level === "error" ? toast.error : e.level === "success" ? toast.success : e.level === "warning" ? toast.warning : toast;
      fn(e.text);
      return;
    }
    default:
      return;
  }
}

export async function loadBootstrap() {
  const b = await api.call("GET /api/bootstrap");
  useApp.getState().hydrate(b);
  applyTheme(b.settings.theme);
  return b;
}

/** Fetch the newest page of a conversation and merge it (used on open and after reconnect). */
export async function loadLatestMessages(conversationId: string) {
  const res = await api.call("GET /api/conversations/:id/messages", { params: { id: conversationId }, query: { limit: 50 } });
  useApp.getState().upsertMessages(res.messages, { conversationId, hasMore: res.hasMore, replace: true });
  return res;
}

/** Bootstraps the store, opens the realtime socket and keeps everything in sync. */
export function useRealtime() {
  const router = useRouter();
  const qc = useQueryClient();

  useEffect(() => {
    let cancelled = false;
    let everOpen = false;

    const resync = async () => {
      try {
        await loadBootstrap();
        useApp.setState({ activity: {} });
        const st = useApp.getState();
        // drop cached pages of inactive conversations, refresh the active one
        const keep = st.activeConversationId;
        useApp.setState({
          convMessages: keep && st.convMessages[keep] ? { [keep]: st.convMessages[keep]! } : {},
          taskMessages: {},
        });
        if (keep) await loadLatestMessages(keep);
        void qc.invalidateQueries();
      } catch (err) {
        if (isUnauthorized(err)) router.replace("/login");
      }
    };

    (async () => {
      try {
        await loadBootstrap();
      } catch (err) {
        if (cancelled) return;
        if (isUnauthorized(err)) {
          router.replace("/login");
          return;
        }
        useApp.setState({ status: "error" });
        return;
      }
      if (cancelled) return;
      socket = createSocket({
        url: wsUrl,
        validate: process.env.NODE_ENV !== "production",
        onEvent: (e) => {
          // Electron has no Web Push: local notifications, decided against the pre-event state.
          desktopNotify(e, (url) => router.push(url));
          trackStepTiming(e);
          onHarnessInstallEvent(e);
          useApp.getState().applyEvent(e);
          syncQueries(qc, e);
        },
        onState: (state) => {
          useApp.getState().setSocket(state);
          if (state === "open") {
            socket?.send({ type: "conversation.focus", conversationId: useApp.getState().activeConversationId });
            if (everOpen) void resync();
            everOpen = true;
          }
        },
      });
    })();

    const onOnline = () => socket?.reconnect();
    const onVisible = () => {
      if (document.visibilityState === "visible" && useApp.getState().socket === "closed") socket?.reconnect();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      socket?.close();
      socket = null;
    };
  }, [qc, router]);

  // Badge: unread chats + pending approvals → taskbar/dock and document title.
  useEffect(() => {
    const compute = () => {
      const s = useApp.getState();
      let n = 0;
      for (const c of Object.values(s.conversations)) if (!c.settings.muted) n += c.unread;
      for (const a of Object.values(s.approvals)) if (a.status === "pending") n++;
      return n;
    };
    let last = -1;
    const apply = () => {
      const n = compute();
      if (n === last) return;
      last = n;
      getDesktop()?.setBadgeCount(n);
      document.title = n > 0 ? `(${n}) BibuBots` : "BibuBots";
    };
    apply();
    return useApp.subscribe(apply);
  }, []);
}
