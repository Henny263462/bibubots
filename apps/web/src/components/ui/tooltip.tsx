"use client";

import * as T from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const TooltipProvider = ({ children }: { children: ReactNode }) => (
  <T.Provider delayDuration={450} skipDelayDuration={200}>
    {children}
  </T.Provider>
);

export function Tooltip({
  content,
  children,
  side = "top",
  align = "center",
  disabled,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  disabled?: boolean;
}) {
  if (disabled || !content) return <>{children}</>;
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          align={align}
          sideOffset={6}
          className={cn("anim-pop z-[80] rounded-lg bg-fg px-2 py-1 text-xs font-medium text-bg shadow-pop select-none")}
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
