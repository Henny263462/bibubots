"use client";

import { ClipboardPaste, Maximize2, MonitorOff, Power, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Textarea } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api, vncUrl } from "@/lib/api";
import { copyText, errorMessage } from "@/lib/utils";

type RFBInstance = import("@novnc/novnc").default;
type State = "starting" | "connecting" | "connected" | "disconnected" | "stopped" | "error";

/** The person's own XFCE desktop in the box (noVNC, fully interactive). */
export function DesktopView({ visible }: { visible: boolean }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const rfbRef = useRef<RFBInstance | null>(null);
  const [state, setState] = useState<State>("starting");
  const [error, setError] = useState<string | null>(null);
  // Mounted when the tab is first opened: start right away (session 0 = stopped).
  const [session, setSession] = useState(1);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");

  const start = useCallback(() => {
    setState("starting");
    setError(null);
    setSession((s) => s + 1);
  }, []);

  useEffect(() => {
    if (session === 0) return;
    const el = screenRef.current;
    if (!el) return;
    let cancelled = false;
    let rfb: RFBInstance | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const rect = el.getBoundingClientRect();
    void (async () => {
      try {
        const info = await api.call("POST /api/box/desktop", {
          body: { width: Math.round(Math.max(1024, rect.width)), height: Math.round(Math.max(640, rect.height)) },
        });
        const { default: RFB } = await import("@novnc/novnc");
        if (cancelled) return;
        setState("connecting");
        rfb = new RFB(el, vncUrl(info.vncPath), { shared: true });
        rfb.scaleViewport = true;
        rfb.resizeSession = false;
        rfb.background = "transparent";
        rfb.focusOnClick = true;
        rfb.addEventListener("connect", () => {
          setState("connected");
          rfb?.focus();
        });
        rfb.addEventListener("disconnect", () => {
          if (cancelled) return;
          setState("disconnected");
          retry = setTimeout(() => setSession((s) => s + 1), 3000);
        });
        // Text copied inside the desktop lands in the local clipboard.
        rfb.addEventListener("clipboard", (e) => {
          const text = (e as CustomEvent<{ text: string }>).detail?.text;
          if (text) void copyText(text);
        });
        rfbRef.current = rfb;
      } catch (err) {
        if (cancelled) return;
        setError(errorMessage(err));
        setState("error");
      }
    })();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      try {
        rfb?.disconnect();
      } catch {}
      rfbRef.current = null;
    };
  }, [session]);

  // Keyboard goes to the desktop when its tab is shown again.
  useEffect(() => {
    if (visible) rfbRef.current?.focus();
  }, [visible]);

  const stop = async () => {
    // Session 0 runs the effect cleanup, which disconnects without scheduling a retry.
    setSession(0);
    setState("stopped");
    await api.call("DELETE /api/box/desktop").catch((err) => toast.error(errorMessage(err)));
  };

  const fullscreen = () => {
    const el = frameRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen().then(() => rfbRef.current?.focus());
  };

  const paste = () => {
    const text = pasteText;
    if (!text || !rfbRef.current) return;
    rfbRef.current.clipboardPasteFrom(text);
    setPasteOpen(false);
    setPasteText("");
    toast.success("In der Zwischenablage des Desktops. Dort mit Strg+V einfügen.");
    rfbRef.current.focus();
  };

  const busy = state === "starting" || state === "connecting";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-3">
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted">
          {state === "connected" ? "Dein Desktop in der Box" : state === "stopped" ? "Desktop beendet" : busy ? "Desktop startet …" : ""}
        </span>
        <IconButton label="Text einfügen" size="sm" disabled={state !== "connected"} onClick={() => setPasteOpen(true)}>
          <ClipboardPaste />
        </IconButton>
        <IconButton label="Vollbild" size="sm" disabled={state !== "connected"} onClick={fullscreen}>
          <Maximize2 />
        </IconButton>
        <IconButton label="Neu verbinden" size="sm" onClick={start}>
          <RotateCw />
        </IconButton>
        <IconButton label="Desktop beenden" size="sm" disabled={state === "stopped"} onClick={() => void stop()}>
          <Power />
        </IconButton>
      </div>
      <div ref={frameRef} className="relative min-h-0 flex-1 bg-black">
        <div ref={screenRef} data-native-menu className="absolute inset-0 [&_canvas]:!cursor-default" />
        {state !== "connected" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-[13px] text-white/70">
            {busy ? <Spinner className="size-5" /> : <MonitorOff className="size-5" />}
            {state === "starting"
              ? "Desktop wird gestartet …"
              : state === "connecting"
                ? "Verbinde mit dem Desktop …"
                : state === "disconnected"
                  ? "Verbindung unterbrochen – versuche es erneut …"
                  : state === "stopped"
                    ? "Der Desktop ist beendet. Offene Programme wurden geschlossen."
                    : (error ?? "Der Desktop konnte nicht gestartet werden.")}
            {state === "stopped" || state === "error" ? (
              <Button size="sm" variant="outline" className="border-white/20 bg-transparent text-white hover:bg-white/10" onClick={start}>
                Desktop starten
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <Dialog
        open={pasteOpen}
        onOpenChange={setPasteOpen}
        title="Text in den Desktop einfügen"
        description="Der Text landet in der Zwischenablage des Desktops. Füge ihn dort mit Strg+V ein."
        footer={
          <>
            <Button variant="ghost" onClick={() => setPasteOpen(false)}>
              Abbrechen
            </Button>
            <Button variant="primary" disabled={!pasteText} onClick={paste}>
              Übertragen
            </Button>
          </>
        }
      >
        <Textarea autoFocus rows={6} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Text hier einfügen …" />
      </Dialog>
    </div>
  );
}
