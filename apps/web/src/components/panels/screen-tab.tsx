"use client";

import type { Screen } from "@bibubots/shared";
import { useQuery } from "@tanstack/react-query";
import { Hand, Maximize2, Minimize2, MonitorOff, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { api, vncUrl } from "@/lib/api";
import { qk } from "@/lib/queries";
import { cn, errorMessage, formatRelative } from "@/lib/utils";
import { useApp } from "@/store/app";

type RFBInstance = import("@novnc/novnc").default;

function holderLabel(screen: Screen, taskTitle: (id: string) => string | undefined) {
  const h = screen.holder;
  switch (h.kind) {
    case "none":
      return "Frei";
    case "human":
      return "Du steuerst";
    case "session":
      return "Bot (Chat)";
    case "task":
      return `Auftrag: ${(h.id && taskTitle(h.id)) || "läuft"}`;
  }
}

/** Live noVNC view. View-only unless the human holds the screen. */
function VncView({ screen, interactive }: { screen: Screen; interactive: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const rfbRef = useRef<RFBInstance | null>(null);
  const [state, setState] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    let rfb: RFBInstance | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    setState("connecting");
    void import("@novnc/novnc")
      .then(({ default: RFB }) => {
        if (cancelled) return;
        rfb = new RFB(el, vncUrl(screen.vncPath), { shared: true });
        rfb.scaleViewport = true;
        rfb.resizeSession = false;
        rfb.background = "transparent";
        rfb.viewOnly = !interactive;
        rfb.addEventListener("connect", () => setState("connected"));
        rfb.addEventListener("disconnect", () => {
          closed = true;
          setState("disconnected");
          if (!cancelled) retry = setTimeout(() => setAttempt((a) => a + 1), 3000);
        });
        rfbRef.current = rfb;
      })
      .catch(() => setState("disconnected"));
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      if (rfb && !closed) {
        try {
          rfb.disconnect();
        } catch {}
      }
      rfbRef.current = null;
    };
    // reconnect when the screen path changes or after a drop
  }, [screen.vncPath, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (rfbRef.current) rfbRef.current.viewOnly = !interactive;
    if (interactive) rfbRef.current?.focus();
  }, [interactive, state]);

  return (
    <div className={cn("relative aspect-[16/10] w-full overflow-hidden rounded-2xl border bg-black", interactive ? "border-fg/60" : "border-border")}>
      <div ref={ref} data-native-menu className="absolute inset-0 [&_canvas]:!cursor-default" />
      {state !== "connected" ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[12.5px] text-white/70">
          {state === "connecting" ? <Spinner className="size-5" /> : <MonitorOff className="size-5" />}
          {state === "connecting" ? "Verbinde mit Bildschirm …" : "Keine Verbindung – versuche es erneut …"}
        </div>
      ) : null}
    </div>
  );
}

export function ScreenTab({ botId }: { botId: string }) {
  const upsertScreen = useApp((s) => s.upsertScreen);
  const q = useQuery({ queryKey: qk.screens(botId), queryFn: () => api.call("GET /api/bots/:id/screens", { params: { id: botId } }) });
  useEffect(() => {
    q.data?.forEach(upsertScreen);
  }, [q.data, upsertScreen]);
  const screens = useApp(useShallow((s) => Object.values(s.screens).filter((x) => x.botId === botId)));
  const sorted = useMemo(() => [...screens].sort((a, b) => (a.kind === b.kind ? a.display - b.display : a.kind === "main" ? -1 : 1)), [screens]);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [big, setBig] = useState(false);
  const tasks = useApp((s) => s.tasks);
  const screen = sorted.find((s) => s.id === selected) ?? sorted[0];

  if (q.isLoading && !sorted.length) {
    return (
      <div className="flex justify-center py-16 text-muted">
        <Spinner className="size-5" />
      </div>
    );
  }
  if (!screen) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-[13px] text-muted">
        <MonitorOff className="size-5" />
        Dieser Bot hat noch keinen Bildschirm. Er entsteht, sobald die Box läuft.
      </div>
    );
  }

  const mine = screen.holder.kind === "human";
  const act = async (kind: "takeover" | "release") => {
    setBusy(true);
    try {
      const s = await api.call(kind === "takeover" ? "POST /api/screens/:id/takeover" : "POST /api/screens/:id/release", { params: { id: screen.id } });
      upsertScreen(s);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const viewer = (
    <div className="space-y-3">
      <VncView screen={screen} interactive={mine} />
      <div className="flex items-center gap-2">
        <Badge tone={mine ? "solid" : screen.holder.kind === "none" ? "neutral" : "warning"}>{holderLabel(screen, (id) => tasks[id]?.title)}</Badge>
        {screen.holder.since ? <span className="truncate text-[12px] text-muted">seit {formatRelative(screen.holder.since).replace(/^vor /, "")}</span> : null}
        <div className="flex-1" />
        <IconButton label={big ? "Verkleinern" : "Vergrößern"} size="sm" onClick={() => setBig((v) => !v)}>
          {big ? <Minimize2 /> : <Maximize2 />}
        </IconButton>
        {mine ? (
          <Button size="sm" variant="primary" loading={busy} onClick={() => act("release")}>
            <Undo2 className="size-3.5" /> Zurückgeben
          </Button>
        ) : (
          <Button size="sm" variant="outline" loading={busy} onClick={() => act("takeover")}>
            <Hand className="size-3.5" /> Übernehmen
          </Button>
        )}
      </div>
      {mine ? <p className="text-[12px] text-muted">Du steuerst den Bildschirm. Alle Aufträge sind pausiert, bis du ihn zurückgibst.</p> : null}
      {screen.holder.reason && !mine ? <p className="text-[12px] text-muted">{screen.holder.reason}</p> : null}
    </div>
  );

  return (
    <div className="scroll-area h-full space-y-5 px-4 py-3">
      {sorted.length > 1 ? (
        <div className="flex flex-wrap gap-1">
          {sorted.map((s) => (
            <button
              key={s.id}
              onClick={() => setSelected(s.id)}
              className={cn(
                "h-7 rounded-full px-3 text-[12px] font-medium transition-colors duration-[120ms]",
                s.id === screen.id ? "bg-accent text-accent-fg" : "text-muted hover:bg-hover hover:text-fg",
              )}
            >
              {s.kind === "main" ? "Hauptbildschirm" : `Zusatz :${s.display}`}
            </button>
          ))}
        </div>
      ) : null}

      {big ? (
        <div className="fixed inset-x-4 top-[calc(var(--titlebar-h)+16px)] bottom-4 z-[65] flex flex-col justify-center rounded-3xl border border-border bg-bg p-4 shadow-pop">
          {viewer}
        </div>
      ) : (
        viewer
      )}

      <div>
        <div className="mb-2 text-[12px] font-semibold tracking-wide text-muted uppercase">Warteschlange</div>
        {screen.queue.length === 0 ? (
          <p className="text-[12.5px] text-muted">Niemand wartet.</p>
        ) : (
          <ol className="space-y-1">
            {screen.queue.map((e, i) => (
              <li key={`${e.kind}-${e.id}`} className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2 text-[12.5px]">
                <span className="w-4 text-muted tabular-nums">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate">{e.kind === "task" ? (tasks[e.id]?.title ?? "Auftrag") : "Chat-Sitzung"}</span>
                <span className="truncate text-muted">{e.reason}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
