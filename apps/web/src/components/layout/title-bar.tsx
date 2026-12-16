"use client";

import { DESKTOP_TITLEBAR_HEIGHT, type BibuDesktop } from "@bibubots/shared";
import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

function WinButton({ label, onClick, children, danger }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      className={cn(
        "app-no-drag inline-flex h-full w-[46px] items-center justify-center text-muted transition-colors duration-[120ms] [&_svg]:size-[14px]",
        danger ? "hover:bg-[#e81123] hover:text-white" : "hover:bg-hover hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

/** Custom title bar for the Electron shell (window.bibuDesktop). Renders nothing in the browser. */
export function TitleBar() {
  const [desk, setDesk] = useState<BibuDesktop | null>(null);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const d = window.bibuDesktop;
    if (!d) return;
    document.documentElement.classList.add("is-desktop");
    document.documentElement.dataset.platform = d.platform;
    setDesk(d);
    void d.window.isMaximized().then(setMaximized);
    return d.window.onMaximizedChange(setMaximized);
  }, []);

  if (!desk) return null;
  const mac = desk.platform === "darwin";

  return (
    <div
      className="app-drag fixed inset-x-0 top-0 z-[100] flex items-center border-b border-border bg-surface select-none"
      style={{ height: DESKTOP_TITLEBAR_HEIGHT }}
      onDoubleClick={() => desk.window.toggleMaximize()}
    >
      <div className={cn("flex min-w-0 flex-1 items-center gap-2 px-3", mac && "justify-center pl-[80px]")}>
        <img src="/icon.svg" alt="" className="size-[18px] rounded-[5px]" draggable={false} />
        <span className="text-[12.5px] font-medium tracking-tight text-muted">BibuBots</span>
      </div>
      {!mac ? (
        <div className="flex h-full items-stretch">
          <WinButton label="Minimieren" onClick={() => desk.window.minimize()}>
            <Minus />
          </WinButton>
          <WinButton label={maximized ? "Wiederherstellen" : "Maximieren"} onClick={() => desk.window.toggleMaximize()}>
            {maximized ? <Copy className="-scale-x-100" /> : <Square />}
          </WinButton>
          <WinButton label="Schließen" onClick={() => desk.window.close()} danger>
            <X />
          </WinButton>
        </div>
      ) : null}
    </div>
  );
}
