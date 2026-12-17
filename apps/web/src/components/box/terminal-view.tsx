"use client";

import "@xterm/xterm/css/xterm.css";
import { TerminalServerMsg, type TerminalClientMsg } from "@bibubots/shared";
import { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { vncUrl } from "@/lib/api";
import { cn } from "@/lib/utils";

type XTerm = import("@xterm/xterm").Terminal;

const LIGHT = {
  background: "#ffffff",
  foreground: "#0a0a0a",
  cursor: "#0a0a0a",
  cursorAccent: "#ffffff",
  selectionBackground: "rgba(10,10,10,0.16)",
  black: "#0a0a0a",
  red: "#b42318",
  green: "#1d7a3a",
  yellow: "#8a6100",
  blue: "#1f5fbf",
  magenta: "#8e3aa8",
  cyan: "#0f7380",
  white: "#6b6b6b",
  brightBlack: "#6b6b6b",
  brightRed: "#d92d20",
  brightGreen: "#239447",
  brightYellow: "#a87700",
  brightBlue: "#2f6fd6",
  brightMagenta: "#a54cc0",
  brightCyan: "#138a99",
  brightWhite: "#262626",
};
const DARK = {
  background: "#0a0a0a",
  foreground: "#fafafa",
  cursor: "#fafafa",
  cursorAccent: "#0a0a0a",
  selectionBackground: "rgba(250,250,250,0.22)",
};

const isDark = () => document.documentElement.classList.contains("dark");

/**
 * One xterm.js terminal bound to `GET /api/box/terminals/:id/ws`. Reconnects after drops (core
 * replays the scrollback). Stays mounted while hidden so the session keeps its screen.
 */
export function TerminalView({ id, active, onExit }: { id: string; active: boolean; onExit: (id: string) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<(() => void) | null>(null);
  const [state, setState] = useState<"connecting" | "open" | "lost" | "ended">("connecting");
  const onExitRef = useRef(onExit);
  useEffect(() => {
    onExitRef.current = onExit;
  }, [onExit]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let ended = false;
    let ro: ResizeObserver | null = null;
    let mo: MutationObserver | null = null;
    let last = { cols: 0, rows: 0 };

    const send = (m: TerminalClientMsg) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    };

    void (async () => {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/addon-web-links"),
      ]);
      if (disposed) return;
      const mono = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono").trim();
      const term = new Terminal({
        fontFamily: `${mono ? `${mono}, ` : ""}ui-monospace, "DejaVu Sans Mono", monospace`,
        fontSize: 13,
        lineHeight: 1.2,
        cursorBlink: true,
        scrollback: 10_000,
        allowProposedApi: false,
        theme: isDark() ? DARK : LIGHT,
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.loadAddon(new WebLinksAddon((_e, uri) => window.open(uri, "_blank", "noopener,noreferrer")));
      term.open(host);
      termRef.current = term;

      const doFit = () => {
        if (!host.offsetWidth || !host.offsetHeight) return;
        try {
          fit.fit();
        } catch {
          return;
        }
        if (term.cols !== last.cols || term.rows !== last.rows) {
          last = { cols: term.cols, rows: term.rows };
          send({ t: "resize", cols: Math.max(10, term.cols), rows: Math.max(4, term.rows) });
        }
      };
      fitRef.current = doFit;
      ro = new ResizeObserver(() => doFit());
      ro.observe(host);
      mo = new MutationObserver(() => {
        term.options.theme = isDark() ? DARK : LIGHT;
      });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      term.onData((d) => send({ t: "in", d }));

      const connect = () => {
        if (disposed || ended) return;
        setState("connecting");
        const sock = new WebSocket(vncUrl(`/api/box/terminals/${encodeURIComponent(id)}/ws`));
        ws = sock;
        let first = true;
        sock.onopen = () => {
          setState("open");
          last = { cols: 0, rows: 0 };
          doFit();
        };
        sock.onmessage = (ev) => {
          let msg: TerminalServerMsg;
          try {
            msg = TerminalServerMsg.parse(JSON.parse(String(ev.data)));
          } catch {
            return;
          }
          if (msg.t === "out") {
            // The first frame after (re)attaching is the scrollback replay.
            if (first) term.reset();
            first = false;
            term.write(msg.d);
          } else if (msg.t === "exit") {
            ended = true;
            setState("ended");
            term.write("\r\n\x1b[2m[Sitzung beendet]\x1b[0m\r\n");
            onExitRef.current(id);
          } else {
            term.write(`\r\n\x1b[31m${msg.message}\x1b[0m\r\n`);
          }
        };
        sock.onclose = () => {
          if (ws !== sock) return;
          ws = null;
          if (disposed || ended) return;
          setState("lost");
          retry = setTimeout(connect, 1500);
        };
      };
      connect();
    })();

    return () => {
      disposed = true;
      if (retry) clearTimeout(retry);
      ro?.disconnect();
      mo?.disconnect();
      ws?.close();
      termRef.current?.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [id]);

  useEffect(() => {
    if (!active) return;
    const t = requestAnimationFrame(() => {
      fitRef.current?.();
      termRef.current?.focus();
    });
    return () => cancelAnimationFrame(t);
  }, [active, state]);

  return (
    <div className={cn("relative h-full w-full", !active && "hidden")}>
      <div ref={hostRef} className="absolute inset-0 overflow-hidden px-3 py-2 [&_.xterm-viewport]:!bg-transparent" />
      {state === "connecting" || state === "lost" ? (
        <div className="pointer-events-none absolute top-3 right-4 flex items-center gap-2 rounded-full bg-surface-2 px-3 py-1 text-[12px] text-muted">
          <Spinner className="size-3.5" />
          {state === "lost" ? "Verbindung unterbrochen …" : "Verbinde …"}
        </div>
      ) : null}
    </div>
  );
}
