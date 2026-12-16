"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getQueryClient } from "@/lib/query-client";
import { applyTheme, getStoredTheme } from "@/lib/theme";
import { TitleBar } from "./title-bar";

/** Global app-feel behaviour: no native context menu (except editable fields), no file drops navigating away. */
function useNativeFeel() {
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable='true'], [data-native-menu]")) return;
      e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!(e.target as HTMLElement | null)?.closest("[data-dropzone]")) e.preventDefault();
    };
    const onDragOver = (e: DragEvent) => {
      if (!(e.target as HTMLElement | null)?.closest("[data-dropzone]")) e.preventDefault();
    };
    // Prevent text selection on double/triple click of chrome (not in selectable text).
    const onMouseDown = (e: MouseEvent) => {
      if (e.detail > 1) {
        const t = e.target as HTMLElement | null;
        if (!t?.closest("input, textarea, [contenteditable='true'], .selectable")) e.preventDefault();
      }
    };
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("drop", onDrop);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, []);

  // Follow the OS theme while the preference is "system".
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (getStoredTheme() === "system") applyTheme("system");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Service worker for Web Push; a notification click asks us to navigate (client-side).
  const router = useRouter();
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    const onMessage = (e: MessageEvent) => {
      const msg = e.data as { type?: string; url?: unknown } | null;
      if (msg?.type === "bibu:navigate" && typeof msg.url === "string" && msg.url.startsWith("/")) router.push(msg.url);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [router]);
}

export function Providers({ children }: { children: ReactNode }) {
  useNativeFeel();
  const queryClient = getQueryClient();
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}>
        <TooltipProvider>
          <TitleBar />
          {children}
          <Toaster
            position="bottom-right"
            offset={16}
            gap={8}
            toastOptions={{
              className:
                "!rounded-2xl !border !border-border !bg-bg !text-fg !shadow-pop !font-sans !text-[13.5px] !py-3 !px-4",
            }}
          />
        </TooltipProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
