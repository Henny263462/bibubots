"use client";

import * as T from "@radix-ui/react-tabs";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const Tabs = T.Root;
export const TabsContent = ({ className, ...props }: ComponentProps<typeof T.Content>) => (
  <T.Content className={cn("outline-none", className)} {...props} />
);

/** Pill-style tab list (scrolls horizontally if needed). */
export function TabsList({ className, ...props }: ComponentProps<typeof T.List>) {
  return <T.List className={cn("no-scrollbar flex items-center gap-1 overflow-x-auto", className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-muted transition-colors duration-[120ms]",
        "hover:text-fg data-[state=active]:bg-surface-2 data-[state=active]:text-fg [&_svg]:size-3.5",
        className,
      )}
      {...props}
    />
  );
}
